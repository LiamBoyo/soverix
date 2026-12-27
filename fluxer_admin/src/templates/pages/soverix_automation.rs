// SPDX-License-Identifier: AGPL-3.0-or-later

use crate::{
    acl,
    config::AdminConfig,
    middleware::auth::AuthContext,
    templates::{
        components::{
            error_display::error_alert,
            form::{csrf_input, danger_button, submit_button, text_input},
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
    /// Missing in the answer of an API without the automatic roles.
    #[serde(default)]
    pub auto_role: bool,
    /// Missing in the answer of an API without the message protection.
    #[serde(default)]
    pub protection: bool,
    /// Missing in the answer of an API without the case log.
    #[serde(default)]
    pub case_log: bool,
    /// None: the system account writes. Missing in the answer of an API without a sender account.
    #[serde(default)]
    pub sender: Option<SenderState>,
}

#[derive(Debug, Deserialize)]
pub struct SenderState {
    pub id: String,
    pub name: Option<String>,
    pub problem: Option<String>,
    #[serde(default)]
    pub has_token: bool,
}

fn problem_text(problem: &str) -> &'static str {
    match problem {
        "missing" => "The account does not exist.",
        "deleted" => "The account is deleted.",
        "disabled" => "The account is disabled or limited.",
        "not_system" => "The account is not a bot with system status any more.",
        _ => "The account cannot be used.",
    }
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
            (soverix_page_header(config, "Automation", "Welcome messages, goodbye messages, automatic roles, a word filter, a message protection and a case log that communities can turn on in their settings"))
            @if let Some(settings) = settings {
                (switch_card(config, settings.enabled, can_edit, csrf_token))
                (sender_card(&config.base_path, settings.sender.as_ref(), can_edit, csrf_token))
                (auto_role_card(config, settings, can_edit, csrf_token))
                (word_filter_card(config, settings, can_edit, csrf_token))
                (protection_card(config, settings, can_edit, csrf_token))
                (case_log_card(config, settings, can_edit, csrf_token))
            } @else {
                (error_alert("Failed to load the automation settings"))
            }
        }
    };
    admin_layout(config, auth, "Automation", SOVERIX_KEY, None, content)
}

fn sender_card(
    base_path: &str,
    sender: Option<&SenderState>,
    can_edit: bool,
    csrf_token: &str,
) -> Markup {
    let action = format!("{base_path}/soverix-automation/sender");
    card_with_header(
        "Sender account",
        html! {
            @if let Some(sender) = sender {
                @if let Some(problem) = &sender.problem {
                    div class="mb-4" {
                        (error_alert(&format!(
                            "{} Until this is fixed, the system account of the instance sends every message.",
                            problem_text(problem)
                        )))
                    }
                }
                @if sender.has_token {
                    div class="mb-4" {
                        (error_alert("This bot has a token again, so whoever knows it can write in its name. Save the sender once more to revoke the token."))
                    }
                }
                p class="mb-4 text-sm text-neutral-500" {
                    "Messages come from "
                    a class="underline" href={(base_path) "/users/" (sender.id)} {
                        (sender.name.as_deref().unwrap_or("an unknown account")) " (" (sender.id) ")"
                    }
                    ", with the AUTO tag."
                }
            } @else {
                p class="mb-4 text-sm text-neutral-500" {
                    "No account is set. The system account of the instance sends every message."
                }
            }
            p class="mb-4 text-sm text-neutral-500" {
                "It sends the welcome and goodbye messages, the log entries and the notices about warnings. It has to be a bot with system status. Saving revokes the token of the bot, because it does not need one."
            }
            @if can_edit {
                form method="post" action=(action) class="space-y-4" {
                    (csrf_input(csrf_token))
                    (text_input("user_id", "User ID of the bot", sender.map_or("", |sender| sender.id.as_str()), "Empty: the system account"))
                    (submit_button("Save"))
                }
            }
        },
    )
}

fn auto_role_card(
    config: &AdminConfig,
    settings: &AutomationAdminState,
    can_edit: bool,
    csrf_token: &str,
) -> Markup {
    card_with_header(
        "Automatic roles",
        html! {
            p class="mb-4 text-sm text-neutral-500" {
                @if settings.auto_role {
                    "Automatic roles are on. Communities can give new members a role after a wait, or after they accepted the rules. Turning it off pauses this and keeps the settings and the waiting members."
                } @else {
                    "Automatic roles are off. Communities do not see them, and nobody gets a role."
                }
            }
            p class="mb-4 text-sm text-neutral-500" {
                "Accepting the rules uses self-assignable roles. They have a switch of their own in the instance config."
            }
            @if settings.auto_role && !settings.enabled {
                p class="mb-4 text-sm text-neutral-500" {
                    "Automation is off, so automatic roles do nothing either."
                }
            }
            @if can_edit {
                form method="post" action={(config.base_path) "/soverix-automation/auto-role"} {
                    (csrf_input(csrf_token))
                    input type="hidden" name="enabled" value=(!settings.auto_role);
                    @if settings.auto_role { (danger_button("Turn off")) } @else { (submit_button("Turn on")) }
                }
            }
        },
    )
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

fn protection_card(
    config: &AdminConfig,
    settings: &AutomationAdminState,
    can_edit: bool,
    csrf_token: &str,
) -> Markup {
    card_with_header(
        "Message protection",
        html! {
            p class="mb-4 text-sm text-neutral-500" {
                @if settings.protection {
                    "The message protection is on. Communities can stop spam, mass mentions and unwanted links. Turning it off stops every rule and keeps the settings."
                } @else {
                    "The message protection is off. Communities do not see it, and no message is checked."
                }
            }
            @if settings.protection && !settings.enabled {
                p class="mb-4 text-sm text-neutral-500" {
                    "Automation is off, so the message protection does nothing either."
                }
            }
            @if can_edit {
                form method="post" action={(config.base_path) "/soverix-automation/protection"} {
                    (csrf_input(csrf_token))
                    input type="hidden" name="enabled" value=(!settings.protection);
                    @if settings.protection { (danger_button("Turn off")) } @else { (submit_button("Turn on")) }
                }
            }
        },
    )
}

fn case_log_card(
    config: &AdminConfig,
    settings: &AutomationAdminState,
    can_edit: bool,
    csrf_token: &str,
) -> Markup {
    card_with_header(
        "Case log",
        html! {
            p class="mb-4 text-sm text-neutral-500" {
                @if settings.case_log {
                    "The case log is on. Communities can keep the warnings, timeouts, kicks and bans of their members, with notes. Turning it off hides the cases and adds no new ones. Old cases are still deleted on time."
                } @else {
                    "The case log is off. Communities do not see it, and no case is written."
                }
            }
            p class="mb-4 text-sm text-neutral-500" {
                "Every community sees only its own cases."
            }
            @if settings.case_log && !settings.enabled {
                p class="mb-4 text-sm text-neutral-500" {
                    "Automation is off, so the case log does nothing either."
                }
            }
            @if can_edit {
                form method="post" action={(config.base_path) "/soverix-automation/case-log"} {
                    (csrf_input(csrf_token))
                    input type="hidden" name="enabled" value=(!settings.case_log);
                    @if settings.case_log { (danger_button("Turn off")) } @else { (submit_button("Turn on")) }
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
    fn a_switch_the_api_does_not_know_counts_as_off() {
        let old: AutomationAdminState = serde_json::from_str(r#"{"enabled": true}"#).unwrap();
        assert!(old.enabled && !old.word_filter && !old.auto_role && !old.protection);
        assert!(!old.case_log && old.sender.is_none());
        let new: AutomationAdminState = serde_json::from_str(
            r#"{"enabled": false, "word_filter": true, "auto_role": true, "protection": true, "case_log": true}"#,
        )
        .unwrap();
        assert!(!new.enabled && new.word_filter && new.auto_role && new.protection);
        assert!(new.case_log);
    }

    #[test]
    fn a_broken_sender_and_a_new_token_are_shown() {
        let state = |problem: &str, has_token: bool| -> SenderState {
            serde_json::from_str(&format!(
                r#"{{"id": "5", "name": "Sovi", "problem": {problem}, "has_token": {has_token}}}"#
            ))
            .unwrap()
        };
        let render =
            |sender: Option<&SenderState>| sender_card("", sender, true, "csrf").into_string();
        assert!(render(None).contains("No account is set"));
        let good = render(Some(&state("null", false)));
        assert!(good.contains("Sovi (5)") && !good.contains("role=\"alert\""));
        assert!(render(Some(&state("\"disabled\"", false))).contains("disabled or limited"));
        assert!(render(Some(&state("null", true))).contains("has a token again"));
    }
}
