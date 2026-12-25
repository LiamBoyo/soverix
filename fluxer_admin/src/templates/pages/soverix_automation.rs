// SPDX-License-Identifier: AGPL-3.0-or-later

use crate::{
    acl,
    config::AdminConfig,
    middleware::auth::AuthContext,
    templates::{
        components::{
            error_display::error_alert,
            form::{csrf_input, danger_button, submit_button},
            page_container::{card_with_header, page_header},
        },
        layout::admin_layout,
    },
};
use maud::{Markup, html};
use serde::Deserialize;

#[derive(Debug, Deserialize)]
pub struct AutomationAdminState {
    pub enabled: bool,
}

pub fn automation_page(
    config: &AdminConfig,
    auth: &AuthContext,
    settings: Option<&AutomationAdminState>,
    csrf_token: &str,
) -> Markup {
    let acls = auth.acls();
    let can_edit = acl::has_permission(acls, acl::INSTANCE_CONFIG_UPDATE);
    let content = html! {
        div class="space-y-6" {
            (page_header("Automation", Some("Welcome and goodbye messages that communities can turn on in their settings")))
            @if let Some(settings) = settings {
                (switch_card(config, settings.enabled, can_edit, csrf_token))
            } @else {
                (error_alert("Failed to load the automation settings"))
            }
        }
    };
    admin_layout(
        config,
        auth,
        "Automation",
        "soverix-automation",
        None,
        content,
    )
}

fn switch_card(config: &AdminConfig, enabled: bool, can_edit: bool, csrf_token: &str) -> Markup {
    card_with_header(
        "Instance switch",
        html! {
            p class="mb-4 text-sm text-neutral-500" {
                @if enabled {
                    "Automation is on. Turning it off stops every message, drops the waiting ones and keeps the settings of the communities."
                } @else {
                    "Automation is off. Communities do not see the settings, and no message is sent."
                }
            }
            p class="mb-4 text-sm text-neutral-500" {
                "A change can take up to five minutes to reach open clients."
            }
            @if can_edit {
                form method="post" action={(config.base_path) "/soverix-automation/enabled"} {
                    (csrf_input(csrf_token))
                    input type="hidden" name="enabled" value=(!enabled);
                    @if enabled { (danger_button("Turn off")) } @else { (submit_button("Turn on")) }
                }
            }
        },
    )
}
