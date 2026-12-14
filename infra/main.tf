variable "admin_cidr" {
  type = string
  validation {
    condition     = can(cidrnetmask(var.admin_cidr)) && endswith(var.admin_cidr, "/32")
    error_message = "Use a single administrative IPv4 /32 address."
  }
}
variable "key_path" { type = string }

data "tencentcloud_images" "ubuntu" {
  image_type       = ["PUBLIC_IMAGE"]
  image_name_regex = "Ubuntu.*24[.]04.*64"
  instance_type    = "S5.MEDIUM2"
}
locals {
  zone  = "ap-guangzhou-6"
  host  = tencentcloud_instance.studio.public_ip
  files = concat(["index.html", "app.js", "runtime.js", "style.css", "agents.mjs", "server.mjs", "Dockerfile", ".dockerignore", "compose.yaml", "compose.hy.yaml", "engine.mjs", "queue.mjs", "errors.mjs", "quota.mjs", "template-snapshot.mjs", "home-ideas.txt", "infra/drain.mjs", "check.mjs", "frame-html.mjs", "acceptance.mjs", "project-contract.mjs", "Dockerfile.verify", "verify.mjs", "package.json", "package-lock.json", "dist/h5.json", "dist/frame.js", "dist/editor.css", "dist/editor.js"], sort(tolist(fileset("${path.module}/..", "assets/*.jpg"))), sort(tolist(fileset("${path.module}/..", "src/**"))))
}
resource "tencentcloud_vpc" "studio" {
  name       = "app-studio-day"
  cidr_block = "10.86.0.0/16"
}
resource "tencentcloud_subnet" "studio" {
  name              = "app-studio-day"
  vpc_id            = tencentcloud_vpc.studio.id
  cidr_block        = "10.86.1.0/24"
  availability_zone = local.zone
}
resource "tencentcloud_security_group" "studio" {
  name = "app-studio-day"
}
resource "tencentcloud_security_group_rule" "inbound" {
  for_each          = { "22" = var.admin_cidr, "80" = "0.0.0.0/0", "443" = "0.0.0.0/0", "4443" = "0.0.0.0/0", "3000" = "0.0.0.0/0", "4000" = "0.0.0.0/0" }
  security_group_id = tencentcloud_security_group.studio.id
  type              = "ingress"
  ip_protocol       = "TCP"
  port_range        = each.key
  cidr_ip           = each.value
  policy            = "ACCEPT"
}
resource "tencentcloud_security_group_rule" "outbound" {
  security_group_id = tencentcloud_security_group.studio.id
  type              = "egress"
  ip_protocol       = "ALL"
  cidr_ip           = "0.0.0.0/0"
  policy            = "ACCEPT"
}
resource "tencentcloud_key_pair" "studio" {
  key_name   = "app_studio_day"
  public_key = trimspace(file("${var.key_path}.pub"))
}
resource "tencentcloud_instance" "studio" {
  instance_name              = "app-studio-day"
  availability_zone          = local.zone
  instance_type              = "S5.MEDIUM2"
  instance_charge_type       = "POSTPAID_BY_HOUR"
  image_id                   = data.tencentcloud_images.ubuntu.images[0].image_id
  system_disk_type           = "CLOUD_PREMIUM"
  system_disk_size           = 50
  allocate_public_ip         = true
  internet_charge_type       = "TRAFFIC_POSTPAID_BY_HOUR"
  internet_max_bandwidth_out = 2
  release_address            = true
  vpc_id                     = tencentcloud_vpc.studio.id
  subnet_id                  = tencentcloud_subnet.studio.id
  orderly_security_groups    = [tencentcloud_security_group.studio.id]
  key_ids                    = [tencentcloud_key_pair.studio.id]
  depends_on                 = [tencentcloud_security_group_rule.inbound, tencentcloud_security_group_rule.outbound]
  tags                       = { StudioName = "app-studio", IntendedLifetime = "72h" }
}
resource "terraform_data" "expires" {
  depends_on       = [tencentcloud_instance.studio]
  triggers_replace = [tencentcloud_instance.studio.id]
  input            = timeadd(timestamp(), "72h")
  lifecycle {
    ignore_changes = [input]
  }
}
# Only extend explicitly approved deadlines. New instances keep the 72-hour default.
variable "expiry_extensions" {
  type    = map(string)
  default = {}
}
locals {
  expiry_utc = timeadd(terraform_data.expires.output, lookup(var.expiry_extensions, terraform_data.expires.output, "0h"))
}
resource "tencentcloud_cvm_action_timer" "expiry" {
  instance_id = tencentcloud_instance.studio.id
  action_timer {
    timer_action = "TerminateInstances"
    action_time  = local.expiry_utc
  }
}
output "expiry_utc" { value = local.expiry_utc }
resource "terraform_data" "release" {
  depends_on = [tencentcloud_cvm_action_timer.expiry]

  triggers_replace = [tencentcloud_instance.studio.id, [for f in local.files : filesha256("${path.module}/../${f}")]]
  connection {
    type        = "ssh"
    user        = "ubuntu"
    host        = local.host
    private_key = file(var.key_path)
    timeout     = "8m"
  }
  provisioner "remote-exec" {
    inline = ["set -eu", "mkdir -p ~/studio/assets", "sudo mkdir -p /etc/docker", "if ! sudo test -e /etc/docker/daemon.json; then echo '${jsonencode({ registry-mirrors = ["https://mirror.ccs.tencentyun.com"] })}' | sudo tee /etc/docker/daemon.json; fi", "sudo cloud-init status --wait || test $? -eq 2", "if ! sudo docker compose version; then sudo apt-get update && sudo DEBIAN_FRONTEND=noninteractive apt-get install -y docker.io docker-compose-v2; fi", "sudo systemctl enable --now docker"]
  }
  provisioner "file" {
    source      = "${path.module}/release.tar"
    destination = "/home/ubuntu/release.tar"
  }
  provisioner "remote-exec" {
    inline = ["set -eu", "cd ~/studio", "tar -xf ../release.tar", "old=$(sudo docker compose ps -q studio 2>/dev/null || true)", "if test x$old != x; then sudo docker exec -i $old node --input-type=module - < infra/drain.mjs; fi", "trap 'if test -n x$old && test x$old != x; then sudo docker exec $old rm -f /tmp/studio-drain 2>/dev/null || true; fi' EXIT", "printf 'PUBLIC_IP=%s\\nMODEL_ENABLED=no\\n' '${local.host}' > .env", "if test -s /home/ubuntu/.studio-deepseek && test -s /home/ubuntu/.studio-ds-endpoint; then grep -Ex 'HY_ENDPOINT=ep-[a-z0-9-]+' /home/ubuntu/.studio-ds-endpoint >> .env; sudo docker compose -f compose.yaml -f compose.hy.yaml up -d --build; else sudo docker compose up -d --build; fi", "curl --retry 12 --retry-all-errors --retry-delay 2 -fsS -H 'Host: ${local.host}:3000' http://127.0.0.1:3000/api/session"]
  }
}
output "studio_url" { value = "http://${local.host}:3000/" }
output "site_origin" { value = "http://${local.host}:4000" }


