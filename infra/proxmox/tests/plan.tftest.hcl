# terraform test — plan-only, Proxmox API mocked: no call reaches a real node, nothing is provisioned.

mock_provider "proxmox" {}

override_resource {
  target          = random_password.generated
  override_during = plan
  values          = { result = "generated_secret_00000000000000000" }
}

variables {
  app_name          = "demo-app"
  proxmox_endpoint  = "https://pve.invalid:8006/"
  proxmox_api_token = "00000000-0000-0000-0000-000000000000"
  node_name         = "pve-test"
  ssh_host          = "127.0.0.1"
  datastore_id      = "local"
  bridge            = "vmbr1"
  bridge_address    = "10.10.10.1/24"
  vm_id             = 999
  ipv4_address      = "10.10.10.99/24"
  template_file_id  = "local:vztmpl/ubuntu-24.04-standard_24.04-2_amd64.tar.zst"
  compose_file      = "tests/fixtures/compose.yml"
  extra_files       = {}

  # terraform test also loads a local terraform.tfvars and TF_VAR_* from the shell: pin every input the
  # assertions depend on.
  cloudflare_tunnel_token = null
  env_file                = null
  image_tag               = "latest"
  compose_profiles        = []
  generated_secrets       = { DB_PASSWORD = 32 }
  required_env_keys       = ["DB_PASSWORD", "API_KEY", "PUBLIC_URL", "ADMIN_EMAIL"]
  strong_secret_keys      = ["DB_PASSWORD"]
  app_env                 = { API_KEY = "abc", PUBLIC_URL = "https://home.example.com", ADMIN_EMAIL = "a@example.com" }
}

run "env_renders" {
  command = plan

  assert {
    condition     = strcontains(local.env_content, "API_KEY=abc\n")
    error_message = "app_env not rendered"
  }
  assert {
    condition     = strcontains(local.env_content, "DB_PASSWORD=generated_secret_00000000000000000\n")
    error_message = "generated secret not used"
  }
  assert {
    condition     = strcontains(local.env_content, "IMAGE_TAG=latest\n")
    error_message = "IMAGE_TAG not rendered"
  }
  assert {
    condition     = strcontains(local.env_content, "COMPOSE_PROFILES=\n")
    error_message = "tunnel profile must be off without a token"
  }
  assert {
    condition     = local.gateway == "10.10.10.1"
    error_message = "gateway should come from bridge_address"
  }
  assert {
    condition     = length(proxmox_download_file.template) == 0
    error_message = "template must not be downloaded when template_file_id is set"
  }
  assert {
    condition     = strcontains(local.appctl, "APP=\"demo-app\"") && !strcontains(local.appctl, "__APP_NAME__")
    error_message = "appctl placeholders not rendered"
  }
}

run "tunnel_and_overrides" {
  command = plan

  variables {
    cloudflare_tunnel_token = "fake-tunnel-token-0000000000000000"
    image_tag               = "sha-abc"
    compose_profiles        = ["workers"]
    app_env                 = { API_KEY = "abc", DB_PASSWORD = "supplied_password_long_enough", PUBLIC_URL = "https://home.example.com", ADMIN_EMAIL = "a@example.com" }
  }

  assert {
    condition     = strcontains(local.env_content, "COMPOSE_PROFILES=workers,tunnel\n")
    error_message = "profiles not merged with tunnel"
  }
  assert {
    condition     = local.cloudflared_env == "TUNNEL_TOKEN=fake-tunnel-token-0000000000000000\n"
    error_message = "cloudflared.env not rendered"
  }
  assert {
    condition     = !strcontains(local.env_content, "fake-tunnel-token-0000000000000000")
    error_message = "the tunnel token must not reach the app .env"
  }
  assert {
    condition     = strcontains(local.env_content, "IMAGE_TAG=sha-abc\n")
    error_message = "image_tag not applied"
  }
  assert {
    condition     = strcontains(local.env_content, "DB_PASSWORD=supplied_password_long_enough\n")
    error_message = "app_env must win over generated secrets"
  }
}

run "empty_tunnel_token_fails" {
  command = plan

  variables {
    cloudflare_tunnel_token = ""
  }

  expect_failures = [var.cloudflare_tunnel_token]
}

run "missing_key_fails" {
  command = plan

  variables {
    app_env = {}
  }

  expect_failures = [terraform_data.deploy]
}

run "placeholder_fails" {
  command = plan

  variables {
    app_env = { API_KEY = "SECRET", PUBLIC_URL = "https://home.example.com", ADMIN_EMAIL = "a@example.com" }
  }

  expect_failures = [terraform_data.deploy]
}

run "weak_secret_fails" {
  command = plan

  variables {
    app_env = { API_KEY = "abc", DB_PASSWORD = "short", PUBLIC_URL = "https://home.example.com", ADMIN_EMAIL = "a@example.com" }
  }

  expect_failures = [terraform_data.deploy]
}

run "ip_outside_bridge_subnet_fails" {
  command = plan

  variables {
    ipv4_address = "192.168.1.20/24"
  }

  expect_failures = [proxmox_virtual_environment_container.app]
}

run "http_public_url_fails" {
  command = plan

  variables {
    app_env = { API_KEY = "abc", PUBLIC_URL = "http://home.example.com", ADMIN_EMAIL = "a@example.com" }
  }

  expect_failures = [terraform_data.deploy]
}
