// SPDX-License-Identifier: AGPL-3.0-or-later

pub mod icons;

use self::icons::{IconCategory, IconPage, badge_label, badge_options};
use crate::{
    acl,
    config::AdminConfig,
    middleware::auth::AuthContext,
    templates::{
        components::{
            error_display::error_alert,
            form::{
                FORM_INPUT_CLASS, FORM_LABEL_CLASS, FORM_SELECT_CLASS, csrf_input, danger_button,
                secondary_button, secondary_button_for, submit_button,
            },
            page_container::{card_with_header, page_header},
        },
        layout::admin_layout,
    },
};
use maud::{Markup, html};
use serde::Deserialize;

#[derive(Debug, Deserialize)]
pub struct BlockedTag {
    pub phrase: String,
    pub mode: String,
}

#[derive(Debug, Deserialize)]
pub struct GuildTagAdminState {
    pub enabled: bool,
    pub blocklist: Vec<BlockedTag>,
    #[serde(default)]
    pub icon_categories: Vec<IconCategory>,
}

#[derive(Debug, Deserialize)]
pub struct GuildTagDetail {
    pub configured: bool,
    pub enabled: bool,
    pub tag: Option<String>,
    pub badge: Option<String>,
    pub color: Option<u32>,
    pub staff_disabled: bool,
    pub staff_disabled_by: Option<String>,
    pub staff_disabled_reason: Option<String>,
    pub staff_granted_tag: Option<String>,
    pub available_badges: Vec<String>,
    #[serde(default)]
    pub icon_categories: Vec<IconCategory>,
}

pub fn guild_tags_page(
    config: &AdminConfig,
    auth: &AuthContext,
    settings: Option<&GuildTagAdminState>,
    guild_id: Option<&str>,
    guild: Option<&GuildTagDetail>,
    icon_id: Option<&str>,
    csrf_token: &str,
) -> Markup {
    let acls = auth.acls();
    let can_edit = acl::has_permission(acls, acl::INSTANCE_CONFIG_UPDATE);
    let can_moderate = acl::has_permission(acls, acl::GUILD_UPDATE_SETTINGS);
    let icon_page = settings.map(|settings| IconPage {
        config,
        categories: &settings.icon_categories,
        can_edit,
        csrf_token,
    });
    let content = html! {
        div class="space-y-6" {
            (page_header("Server Tags", Some("Short tags that members of a guild can wear next to their name")))
            @if let (Some(page), Some(icon_id), true) = (&icon_page, icon_id, can_edit) {
                (page.editor_card(icon_id))
            }
            @if let Some(settings) = settings {
                (switch_card(config, settings.enabled, can_edit, csrf_token))
            } @else if acl::has_permission(acls, acl::INSTANCE_CONFIG_VIEW) {
                (error_alert("Failed to load the server tag settings"))
            }
            @if let Some(page) = &icon_page { (page.library_card()) }
            (guild_card(config, guild_id, guild, can_moderate, csrf_token))
            @if let Some(settings) = settings {
                (blocklist_card(config, &settings.blocklist, can_edit, csrf_token))
            }
        }
    };
    admin_layout(
        config,
        auth,
        "Server Tags",
        "soverix-guild-tags",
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
                    "Server tags are on. Turning them off hides every tag, and keeps what guilds and users chose."
                } @else {
                    "Server tags are off. Nobody can see, set or wear a tag."
                }
            }
            @if can_edit {
                form method="post" action={(config.base_path) "/soverix-guild-tags/enabled"} {
                    (csrf_input(csrf_token))
                    input type="hidden" name="enabled" value=(!enabled);
                    @if enabled { (danger_button("Turn off")) } @else { (submit_button("Turn on")) }
                }
            }
        },
    )
}

fn guild_card(
    config: &AdminConfig,
    guild_id: Option<&str>,
    guild: Option<&GuildTagDetail>,
    can_moderate: bool,
    csrf_token: &str,
) -> Markup {
    card_with_header(
        "Tag of a guild",
        html! {
            form method="get" action={(config.base_path) "/soverix-guild-tags"} class="mb-4 flex flex-wrap items-end gap-2" {
                div {
                    label for="guild_id" class=(FORM_LABEL_CLASS) { "Guild ID" }
                    input id="guild_id" type="text" name="guild_id" inputmode="numeric" required
                        value=[guild_id] class=(FORM_INPUT_CLASS);
                }
                (secondary_button("Look up"))
            }
            @if let Some(id) = guild_id {
                @match guild {
                    None => { (error_alert("Failed to load the tag of this guild")) }
                    Some(guild) => {
                        @if guild.configured {
                            (guild_detail(config, id, guild, can_moderate, csrf_token))
                        } @else {
                            p class="text-sm text-neutral-500" { "This guild has no tag." }
                        }
                        @if can_moderate { (assign_form(config, id, guild, csrf_token)) }
                    }
                }
            }
        },
    )
}

fn guild_detail(
    config: &AdminConfig,
    guild_id: &str,
    guild: &GuildTagDetail,
    can_moderate: bool,
    csrf_token: &str,
) -> Markup {
    let status = match (guild.staff_disabled, guild.enabled) {
        (true, _) => "Disabled by staff",
        (false, true) => "On",
        (false, false) => "Turned off by the guild",
    };
    html! {
        div class="space-y-3 text-sm text-neutral-900" {
            p {
                a href={(config.base_path) "/guilds/" (guild_id)} class="text-blue-600 underline" { (guild_id) }
                ": " strong { (guild.tag.as_deref().unwrap_or("-")) }
                " (badge: " (guild.badge.as_deref().map_or_else(|| "-".to_owned(), |badge| badge_label(&guild.icon_categories, badge))) ") - " (status)
            }
            @if let Some(tag) = &guild.staff_granted_tag {
                p class="text-neutral-500" { "Reserved tag given by staff: " (tag) }
                @if can_moderate {
                    form method="post" action={(config.base_path) "/soverix-guild-tags/guild/tag/take-back"} {
                        (csrf_input(csrf_token))
                        input type="hidden" name="guild_id" value=(guild_id);
                        (danger_button("Take back reserved tag"))
                    }
                }
            }
            @if let Some(admin_id) = &guild.staff_disabled_by {
                p class="text-neutral-500" {
                    "Disabled by " (admin_id)
                    @if let Some(reason) = &guild.staff_disabled_reason { ": " (reason) }
                }
            }
            @if can_moderate {
                form method="post" action={(config.base_path) "/soverix-guild-tags/guild"} class="flex flex-wrap items-end gap-2" {
                    (csrf_input(csrf_token))
                    input type="hidden" name="guild_id" value=(guild_id);
                    input type="hidden" name="disabled" value=(!guild.staff_disabled);
                    div {
                        label for="reason" class=(FORM_LABEL_CLASS) { "Reason (optional)" }
                        input id="reason" type="text" name="reason" maxlength="512" class=(FORM_INPUT_CLASS);
                    }
                    @if guild.staff_disabled {
                        (submit_button("Restore tag"))
                    } @else {
                        (danger_button("Disable tag"))
                    }
                }
            }
        }
    }
}

fn assign_form(
    config: &AdminConfig,
    guild_id: &str,
    guild: &GuildTagDetail,
    csrf_token: &str,
) -> Markup {
    let color = format!("#{:06x}", guild.color.unwrap_or(0x005b_7cfa));
    html! {
        form method="post" action={(config.base_path) "/soverix-guild-tags/guild/tag"} class="mt-6 space-y-3" {
            (csrf_input(csrf_token))
            input type="hidden" name="guild_id" value=(guild_id);
            p class="text-sm text-neutral-500" {
                "Give this guild a tag and turn it on. Blocked tags work here too, but each can belong to only one guild at a time. The cooldown does not apply. "
                "Anyone who sees the tag can also see the name, icon and member count of the guild."
            }
            div class="flex flex-wrap items-end gap-2" {
                div {
                    label for="assign_tag" class=(FORM_LABEL_CLASS) { "Tag" }
                    input id="assign_tag" type="text" name="tag" minlength="2" maxlength="4" required
                        pattern="[A-Za-z0-9]{2,4}" class=(FORM_INPUT_CLASS);
                }
                div {
                    label for="assign_badge" class=(FORM_LABEL_CLASS) { "Badge" }
                    select id="assign_badge" name="badge" class=(FORM_SELECT_CLASS) {
                        @for badge in &guild.available_badges {
                            option value=(badge) selected[guild.badge.as_ref() == Some(badge)] { (badge) }
                        }
                        (badge_options(&guild.icon_categories, guild.badge.as_deref()))
                    }
                }
                div {
                    label for="assign_color" class=(FORM_LABEL_CLASS) { "Badge and card color" }
                    input id="assign_color" type="color" name="color" value=(color) class="block h-10 w-16";
                }
                div {
                    label for="assign_reason" class=(FORM_LABEL_CLASS) { "Reason (optional)" }
                    input id="assign_reason" type="text" name="reason" maxlength="512" class=(FORM_INPUT_CLASS);
                }
                (submit_button("Give tag"))
            }
        }
    }
}

fn blocklist_card(
    config: &AdminConfig,
    blocklist: &[BlockedTag],
    can_edit: bool,
    csrf_token: &str,
) -> Markup {
    card_with_header(
        "Blocked tags",
        html! {
            p class="mb-4 text-sm text-neutral-500" {
                "Lookalikes are blocked too, such as M0D for MOD. A new entry applies to later changes. Disable tags already in use above."
            }
            @if can_edit {
                form method="post" action={(config.base_path) "/soverix-guild-tags/blocklist"} class="mb-4 flex flex-wrap items-end gap-2" {
                    (csrf_input(csrf_token))
                    div {
                        label for="phrase" class=(FORM_LABEL_CLASS) { "Text" }
                        input id="phrase" type="text" name="phrase" maxlength="4" required
                            pattern="[A-Za-z0-9]{1,4}" class=(FORM_INPUT_CLASS);
                    }
                    div {
                        label for="mode" class=(FORM_LABEL_CLASS) { "Match" }
                        select id="mode" name="mode" class=(FORM_SELECT_CLASS) {
                            option value="exact" { "Whole tag" }
                            option value="contains" { "Anywhere in the tag" }
                        }
                    }
                    (submit_button("Block"))
                }
            }
            ul class="divide-y divide-neutral-200" {
                @for entry in blocklist {
                    li class="flex items-center justify-between gap-4 py-2 text-sm text-neutral-900" {
                        span {
                            strong { (entry.phrase) }
                            @if entry.mode == "contains" { " (anywhere in the tag)" }
                        }
                        @if can_edit {
                            form method="post" action={(config.base_path) "/soverix-guild-tags/blocklist/remove"} {
                                (csrf_input(csrf_token))
                                input type="hidden" name="phrase" value=(entry.phrase);
                                (secondary_button_for("Remove", &entry.phrase))
                            }
                        }
                    }
                }
            }
        },
    )
}
