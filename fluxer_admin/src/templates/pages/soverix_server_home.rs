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

const TITLE: &str = "Server Home";

#[derive(Debug, Deserialize)]
pub struct ServerHomeAdminState {
    pub enabled: bool,
}

pub fn server_home_page(
    config: &AdminConfig,
    auth: &AuthContext,
    settings: Option<&ServerHomeAdminState>,
    csrf_token: &str,
) -> Markup {
    let can_edit = acl::has_permission(auth.acls(), acl::INSTANCE_CONFIG_UPDATE);
    let content = html! {
        div class="space-y-6" {
            (soverix_page_header(config, TITLE, "A home page above the channel list that communities put together from blocks"))
            @if let Some(settings) = settings {
                (switch_card(&config.base_path, settings.enabled, can_edit, csrf_token))
                (about_card(config))
            } @else {
                (error_alert("Failed to load the server home settings"))
            }
        }
    };
    admin_layout(config, auth, TITLE, SOVERIX_KEY, None, content)
}

fn switch_card(base_path: &str, enabled: bool, can_edit: bool, csrf_token: &str) -> Markup {
    card_with_header(
        "Instance switch",
        html! {
            p class="mb-4 text-sm text-neutral-500" {
                @if enabled {
                    "Server homes are on. Turning them off hides every home page and stops counting activity. What communities set up is kept."
                } @else {
                    "Server homes are off. No community has a home page, and nobody can set one up."
                }
            }
            p class="mb-4 text-sm text-neutral-500" {
                "The API follows a change at once. Open clients can take up to five minutes."
            }
            @if can_edit {
                form method="post" action={(base_path) "/soverix-server-home/enabled"} {
                    (csrf_input(csrf_token))
                    input type="hidden" name="enabled" value=(!enabled);
                    @if enabled { (danger_button("Turn off")) } @else { (submit_button("Turn on")) }
                }
            }
        },
    )
}

fn about_card(config: &AdminConfig) -> Markup {
    card_with_header(
        "How it works",
        html! {
            ul class="list-disc space-y-2 pl-5 text-sm text-neutral-500" {
                li { "Each community turns its own page on in its settings. It is off until then." }
                li {
                    "The most active members of the week need "
                    a href={(config.base_path) "/soverix-levels"} class="text-brand-primary hover:underline" { "Levels" }
                    " to be on. In the shadow mode activity is counted, but nobody sees the block."
                }
                li { "Members who left the leaderboard or hide their profile are never listed." }
                li { "Phrase bans and blocked sites apply to notices and links, also to those saved earlier." }
            }
        },
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_button_asks_for_the_opposite_state() {
        let render =
            |enabled, can_edit| switch_card("/admin", enabled, can_edit, "csrf").into_string();
        let off = render(false, true);
        assert!(off.contains(r#"name="enabled" value="true""#) && off.contains("Turn on"));
        assert!(off.contains(r#"action="/admin/soverix-server-home/enabled""#));
        let on = render(true, true);
        assert!(on.contains(r#"name="enabled" value="false""#) && on.contains("Turn off"));
        assert!(!render(true, false).contains("<form"));
    }
}
