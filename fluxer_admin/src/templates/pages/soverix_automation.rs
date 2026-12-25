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
pub struct AutomationAdminState {
    pub enabled: bool,
    /// Missing in the answer of an API without the word filter.
    #[serde(default)]
    pub word_filter: bool,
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
            (soverix_page_header(config, "Automation", "Welcome messages, goodbye messages and a word filter that communities can turn on in their settings"))
            @if let Some(settings) = settings {
                (switch_card(config, settings.enabled, can_edit, csrf_token))
                (word_filter_card(config, settings, can_edit, csrf_token))
            } @else {
                (error_alert("Failed to load the automation settings"))
            }
        }
    };
    admin_layout(config, auth, "Automation", SOVERIX_KEY, None, content)
}

fn word_filter_card(
    config: &AdminConfig,
    settings: &AutomationAdminState,
    can_edit: bool,
    csrf_token: &str,
) -> Markup {
    card_with_header(
        "Word filter",
        html! {
            p class="mb-4 text-sm text-neutral-500" {
                @if settings.word_filter {
                    "The word filter is on. Communities can block messages with words from their own list. Turning it off stops every filter and keeps the lists."
                } @else {
                    "The word filter is off. Communities do not see it, and no message is checked."
                }
            }
            @if settings.word_filter && !settings.enabled {
                p class="mb-4 text-sm text-neutral-500" {
                    "Automation is off, so the word filter does nothing either."
                }
            }
            @if can_edit {
                form method="post" action={(config.base_path) "/soverix-automation/word-filter"} {
                    (csrf_input(csrf_token))
                    input type="hidden" name="enabled" value=(!settings.word_filter);
                    @if settings.word_filter { (danger_button("Turn off")) } @else { (submit_button("Turn on")) }
                }
            }
        },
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_api_without_the_word_filter_counts_as_off() {
        let old: AutomationAdminState = serde_json::from_str(r#"{"enabled": true}"#).unwrap();
        assert!(old.enabled && !old.word_filter);
        let new: AutomationAdminState =
            serde_json::from_str(r#"{"enabled": false, "word_filter": true}"#).unwrap();
        assert!(!new.enabled && new.word_filter);
    }
}
