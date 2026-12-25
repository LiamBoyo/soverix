// SPDX-License-Identifier: AGPL-3.0-or-later

use crate::{
    acl,
    config::AdminConfig,
    middleware::auth::AuthContext,
    templates::{
        components::{
            error_display::error_alert,
            form::{csrf_input, danger_button, submit_button},
            page_container::card_with_header,
        },
        layout::admin_layout,
        pages::soverix_hub::{SOVERIX_KEY, soverix_page_header},
    },
};
use maud::{Markup, html};
use serde::Deserialize;

#[derive(Debug, Deserialize)]
pub struct TypingStyleAdminState {
    pub enabled: bool,
}

pub fn typing_styles_page(
    config: &AdminConfig,
    auth: &AuthContext,
    settings: Option<&TypingStyleAdminState>,
    csrf_token: &str,
) -> Markup {
    let acls = auth.acls();
    let can_edit = acl::has_permission(acls, acl::INSTANCE_CONFIG_UPDATE);
    let content = html! {
        div class="space-y-6" {
            (soverix_page_header(config, "Typing Indicators", "Custom typing indicators: emojis, animation and a verb that users pick themselves"))
            @if let Some(settings) = settings {
                (switch_card(config, settings.enabled, can_edit, csrf_token))
            } @else {
                (error_alert("Failed to load the typing indicator settings"))
            }
        }
    };
    admin_layout(
        config,
        auth,
        "Typing Indicators",
        SOVERIX_KEY,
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
                    "Custom typing indicators are on. Turning them off shows the default indicator to everyone, and keeps what users chose."
                } @else {
                    "Custom typing indicators are off. Everyone sees the default indicator, and nobody can change theirs."
                }
            }
            p class="mb-4 text-sm text-neutral-500" {
                "A change can take up to a minute to reach every API process, and up to five minutes to reach open clients."
            }
            @if can_edit {
                form method="post" action={(config.base_path) "/soverix-typing-styles/enabled"} {
                    (csrf_input(csrf_token))
                    input type="hidden" name="enabled" value=(!enabled);
                    @if enabled { (danger_button("Turn off")) } @else { (submit_button("Turn on")) }
                }
            }
        },
    )
}
