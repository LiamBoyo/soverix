// SPDX-License-Identifier: AGPL-3.0-or-later

use crate::{
    acl,
    config::AdminConfig,
    middleware::auth::AuthContext,
    templates::{
        components::{
            badge::{BadgeVariant, badge},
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

const TITLE: &str = "Applications";
/// Drawn again after every change: the list tells whether a rollback is safe.
const PAGE_ID: &str = "soverix-applications";

#[derive(Debug, Deserialize)]
pub struct ApplicationsAdminState {
    pub enabled: bool,
    /// Every community that can only be joined with an application.
    #[serde(default)]
    pub communities: Vec<ApplicationsCommunity>,
}

#[derive(Debug, Deserialize)]
pub struct ApplicationsCommunity {
    pub guild_id: String,
    pub name: String,
    pub open: u64,
    /// For good, not with an end.
    pub invites_disabled: bool,
    /// Its invites were turned off by the button of this page.
    pub stopped: bool,
}

pub fn applications_page(
    config: &AdminConfig,
    auth: &AuthContext,
    settings: Option<&ApplicationsAdminState>,
    csrf_token: &str,
) -> Markup {
    let can_edit = acl::has_permission(auth.acls(), acl::INSTANCE_CONFIG_UPDATE);
    let base_path = &config.base_path;
    let content = html! {
        div id=(PAGE_ID) class="space-y-6" {
            (soverix_page_header(config, TITLE, "Communities that take new members by application: questions, reviewers and decisions"))
            @if let Some(settings) = settings {
                (switch_card(base_path, settings, can_edit, csrf_token))
                (communities_card(base_path, &settings.communities))
                (stop_card(base_path, &settings.communities, can_edit, csrf_token))
                (about_card())
            } @else {
                (error_alert("Failed to load the applications"))
            }
        }
    };
    admin_layout(config, auth, TITLE, SOVERIX_KEY, None, content)
}

fn switch_card(
    base_path: &str,
    settings: &ApplicationsAdminState,
    can_edit: bool,
    csrf_token: &str,
) -> Markup {
    let enabled = settings.enabled;
    card_with_header(
        "Instance switch",
        html! {
            p class="mb-4 text-sm text-neutral-500" {
                @if enabled {
                    "Applications are on. Turning them off does not open any community: those that need an application stay closed, and nobody can apply until this is on again."
                } @else {
                    "Applications are off. No community can start to take them. Those that need one already stay closed, and people are told that nobody can apply right now."
                }
            }
            p class="mb-4 text-sm text-neutral-500" {
                "The API follows a change at once. Open clients can take up to five minutes."
            }
            @if can_edit {
                form method="post" action={(base_path) "/soverix-applications/enabled"}
                    data-admin-refresh-on-success={"#" (PAGE_ID)} {
                    (csrf_input(csrf_token))
                    input type="hidden" name="enabled" value=(!enabled);
                    @if enabled { (danger_button("Turn off")) } @else { (submit_button("Turn on")) }
                }
            }
        },
    )
}

fn communities_card(base_path: &str, communities: &[ApplicationsCommunity]) -> Markup {
    card_with_header(
        "Communities",
        html! {
            @if communities.is_empty() {
                p class="text-sm text-neutral-500" { "No community needs an application." }
            } @else {
                ul class="divide-y divide-neutral-200" {
                    @for community in communities {
                        li class="flex flex-wrap items-center justify-between gap-3 py-3" {
                            div class="min-w-0" {
                                a href={(base_path) "/guilds/" (community.guild_id)} class="block truncate text-sm text-brand-primary hover:underline" { (community.name) }
                                p class="text-xs text-neutral-500" { "Waiting for a decision: " (community.open) }
                            }
                            @if !community.invites_disabled {
                                (badge("Open", BadgeVariant::Success))
                            } @else if community.stopped {
                                (badge("Stopped here", BadgeVariant::Warning))
                            } @else {
                                (badge("Paused by the community", BadgeVariant::Default))
                            }
                        }
                    }
                }
            }
        },
    )
}

fn stop_card(
    base_path: &str,
    communities: &[ApplicationsCommunity],
    can_edit: bool,
    csrf_token: &str,
) -> Markup {
    let is_running = communities
        .iter()
        .any(|community| !community.invites_disabled);
    let is_stopped = communities.iter().any(|community| community.stopped);
    let button = |stopped: bool, content: Markup| {
        html! {
            form method="post" action={(base_path) "/soverix-applications/stopped"}
                data-admin-refresh-on-success={"#" (PAGE_ID)}
                onsubmit=[stopped.then_some("return confirm('Stop joining in every community that takes applications?')")] {
                (csrf_input(csrf_token))
                input type="hidden" name="stopped" value=(stopped);
                (content)
            }
        }
    };
    card_with_header(
        "Before a rollback",
        html! {
            p class="mb-4 text-sm text-neutral-500" {
                "An older version does not know about applications, so everybody with an invite could join these communities. Stop joining here before going back to one. It pauses the invites of every community in the list, which older versions respect too."
            }
            p class="mb-4 text-sm text-neutral-500" {
                "Do not go back until every community above says that it is stopped or paused. Once the newer version runs again, allow joining here. Communities that had paused it on their own stay paused."
            }
            @if can_edit && !communities.is_empty() {
                div class="flex flex-wrap gap-3" {
                    @if is_running { (button(true, danger_button("Stop joining"))) }
                    @if is_stopped { (button(false, submit_button("Allow joining again"))) }
                }
            }
        },
    )
}

fn about_card() -> Markup {
    card_with_header(
        "How it works",
        html! {
            ul class="list-disc space-y-2 pl-5 text-sm text-neutral-500" {
                li { "Each community turns applications on in its settings, with its own questions and reviewers. Members it already has are not affected." }
                li { "It covers every way in: invites, custom links, discovery, previews and automatic joins. The API checks this, also for old clients." }
                li { "Answers are only shown to the owner, the administrators and the reviewers of that community. This page never shows them." }
                li { "An application that nobody decides is closed after 60 days. Answers are deleted 30 days after a rejection and 90 days after an acceptance." }
            }
        },
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    fn community(name: &str, stopped: bool) -> ApplicationsCommunity {
        ApplicationsCommunity {
            guild_id: "42".to_owned(),
            name: name.to_owned(),
            open: 3,
            invites_disabled: stopped,
            stopped,
        }
    }

    #[test]
    fn the_switch_asks_for_the_opposite_state() {
        let render = |enabled, can_edit| {
            let settings = ApplicationsAdminState {
                enabled,
                communities: vec![],
            };
            switch_card("/admin", &settings, can_edit, "csrf").into_string()
        };
        let off = render(false, true);
        assert!(off.contains(r#"name="enabled" value="true""#) && off.contains("Turn on"));
        assert!(off.contains(r#"action="/admin/soverix-applications/enabled""#));
        let on = render(true, true);
        assert!(on.contains(r#"name="enabled" value="false""#) && on.contains("Turn off"));
        assert!(!render(true, false).contains("<form"));
    }

    #[test]
    fn joining_can_be_stopped_and_allowed_again() {
        let render = |communities: &[ApplicationsCommunity], can_edit| {
            stop_card("/admin", communities, can_edit, "csrf").into_string()
        };
        let running = render(&[community("a", false)], true);
        assert!(running.contains(r#"name="stopped" value="true""#) && running.contains("confirm("));
        assert!(!running.contains(r#"value="false""#));
        assert!(running.contains(r##"data-admin-refresh-on-success="#soverix-applications""##));
        let stopped = render(&[community("a", true)], true);
        assert!(stopped.contains(r#"name="stopped" value="false""#));
        assert!(!stopped.contains(r#"value="true""#) && !stopped.contains("confirm("));
        // Somebody turned it on after the others were stopped: that one needs the button too.
        let mixed = render(&[community("a", true), community("b", false)], true);
        assert_eq!(mixed.matches("<form").count(), 2);
        assert!(!render(&[], true).contains("<form"));
        assert!(!render(&[community("a", false)], false).contains("<form"));
    }

    #[test]
    fn the_list_escapes_names_and_marks_the_stopped_ones() {
        // The community lifted the pause on its own: a rollback would let everybody in.
        let reopened = ApplicationsCommunity {
            invites_disabled: false,
            ..community("c", true)
        };
        let list = communities_card("/admin", std::slice::from_ref(&reopened)).into_string();
        assert!(list.contains("Open") && !list.contains("Stopped here"));
        assert!(
            stop_card("/admin", &[reopened], true, "csrf")
                .into_string()
                .contains("Stop joining</")
        );
        let page = communities_card(
            "/admin",
            &[community("<Club>", true), community("b", false)],
        )
        .into_string();
        assert!(page.contains("&lt;Club&gt;") && page.contains(r#"href="/admin/guilds/42""#));
        assert_eq!(page.matches("Stopped here").count(), 1);
        assert!(page.contains("Waiting for a decision: 3"));
    }
}
