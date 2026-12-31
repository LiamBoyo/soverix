// SPDX-License-Identifier: AGPL-3.0-or-later

use crate::{
    acl,
    config::AdminConfig,
    middleware::auth::AuthContext,
    templates::{
        components::{
            error_display::error_alert,
            form::{csrf_input, danger_button, danger_button_for, submit_button},
            page_container::card_with_header,
        },
        layout::admin_layout,
        pages::soverix_hub::{SOVERIX_KEY, soverix_page_header},
    },
};
use maud::{Markup, html};
use serde::Deserialize;

const TITLE: &str = "Server Home";
/// Drawn again after the switch, so the button offers the opposite state.
const PAGE_ID: &str = "soverix-server-home";

#[derive(Debug, Deserialize)]
pub struct ServerHomeAdminState {
    pub enabled: bool,
    #[serde(default)]
    pub covers: Vec<ServerHomeCover>,
}

#[derive(Debug, Deserialize)]
pub struct ServerHomeCover {
    pub guild_id: String,
    pub guild_name: Option<String>,
    pub image_url: String,
    pub uploaded_at: String,
}

pub fn server_home_page(
    config: &AdminConfig,
    auth: &AuthContext,
    settings: Option<&ServerHomeAdminState>,
    csrf_token: &str,
) -> Markup {
    let can_edit = acl::has_permission(auth.acls(), acl::INSTANCE_CONFIG_UPDATE);
    let can_remove = acl::has_permission(auth.acls(), acl::GUILD_UPDATE_SETTINGS);
    let content = html! {
        div id=(PAGE_ID) class="space-y-6" {
            (soverix_page_header(config, TITLE, "A home page above the channel list that communities put together from blocks"))
            @if let Some(settings) = settings {
                (switch_card(&config.base_path, settings.enabled, can_edit, csrf_token))
                (covers_card(&config.base_path, &settings.covers, can_remove, csrf_token))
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
                form method="post" action={(base_path) "/soverix-server-home/enabled"}
                    data-admin-refresh-on-success={"#" (PAGE_ID)} {
                    (csrf_input(csrf_token))
                    input type="hidden" name="enabled" value=(!enabled);
                    @if enabled { (danger_button("Turn off")) } @else { (submit_button("Turn on")) }
                }
            }
        },
    )
}

fn covers_card(
    base_path: &str,
    covers: &[ServerHomeCover],
    can_remove: bool,
    csrf_token: &str,
) -> Markup {
    card_with_header(
        "Cover images",
        html! {
            p class="mb-4 text-sm text-neutral-500" {
                "Images that communities uploaded only for their home page. After a removal the page shows the banner of the community."
            }
            @if covers.is_empty() {
                p class="text-sm text-neutral-500" { "No community has uploaded a cover image." }
            } @else {
                ul class="grid gap-4 sm:grid-cols-2" {
                    @for cover in covers {
                        @let name = cover.guild_name.as_deref().unwrap_or("Unknown community");
                        li class="space-y-2 rounded-lg border border-neutral-200 p-3" {
                            img src=(cover.image_url) alt="" loading="lazy" class="w-full rounded object-cover" style="aspect-ratio: 4 / 1";
                            div class="flex items-center justify-between gap-3" {
                                div class="min-w-0" {
                                    a href={(base_path) "/guilds/" (cover.guild_id)} class="block truncate text-sm text-brand-primary hover:underline" { (name) }
                                    p class="text-xs text-neutral-500" { (cover.uploaded_at.get(..10).unwrap_or_default()) }
                                }
                                @if can_remove {
                                    form method="post" action={(base_path) "/soverix-server-home/covers/remove"}
                                        onsubmit="return confirm('Remove this cover image? The file is deleted.')" {
                                        (csrf_input(csrf_token))
                                        input type="hidden" name="guild_id" value=(cover.guild_id);
                                        (danger_button_for("Remove", name))
                                    }
                                }
                            }
                        }
                    }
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
                li { "Whoever turns off “I appear on the home pages of communities” in My Profile is on no page at all, also not in a team." }
                li { "Phrase bans and blocked sites apply to notices, links, contacts and the titles in the team, also to those saved earlier." }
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
        assert!(off.contains(r##"data-admin-refresh-on-success="#soverix-server-home""##));
        let on = render(true, true);
        assert!(on.contains(r#"name="enabled" value="false""#) && on.contains("Turn off"));
        assert!(!render(true, false).contains("<form"));
    }

    #[test]
    fn staff_can_remove_the_covers() {
        let covers = [ServerHomeCover {
            guild_id: "42".to_owned(),
            guild_name: Some("<Club>".to_owned()),
            image_url: "https://media.test/banners/7/0123abcd.webp?size=640".to_owned(),
            uploaded_at: "2026-12-29T09:00:00.000Z".to_owned(),
        }];
        let render = |can| covers_card("/admin", &covers, can, "csrf").into_string();
        let page = render(true);
        assert!(page.contains(r#"action="/admin/soverix-server-home/covers/remove""#));
        assert!(page.contains(r#"name="guild_id" value="42""#));
        assert!(page.contains("&lt;Club&gt;") && page.contains("banners/7/0123abcd.webp"));
        assert!(!render(false).contains("<form"));
        assert!(
            !covers_card("/admin", &[], true, "csrf")
                .into_string()
                .contains("<form")
        );
    }
}
