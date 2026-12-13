terraform {
  required_version = ">= 1.10, < 2"
  required_providers {
    tencentcloud = {
      source  = "tencentcloudstack/tencentcloud"
      version = "= 1.83.49"
    }
  }
}
provider "tencentcloud" {
  region = "ap-guangzhou"
}
