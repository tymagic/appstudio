mock_provider "tencentcloud" {
  mock_data "tencentcloud_images" {
    defaults = { images = [{ image_id = "img-demo" }] }
  }
}
variables {
  key_path   = "test-placeholder"
  admin_cidr = "192.0.2.1/32"
}
run "guangzhou_day" {
  command = plan
  assert {
    condition     = tencentcloud_cvm_action_timer.expiry.action_timer[0].timer_action == "TerminateInstances" && tencentcloud_instance.studio.tags["IntendedLifetime"] == "72h"
    error_message = "Missing automatic termination"
  }
  assert {
    condition     = tencentcloud_instance.studio.instance_charge_type == "POSTPAID_BY_HOUR" && tencentcloud_instance.studio.availability_zone == "ap-guangzhou-6" && tencentcloud_instance.studio.internet_max_bandwidth_out == 2 && tencentcloud_instance.studio.system_disk_size == 50
    error_message = "Unexpected location, disk, network or billing"
  }
}
run "deny_open_ssh" {
  command = plan
  variables { admin_cidr = "0.0.0.0/0" }
  expect_failures = [var.admin_cidr]
}
