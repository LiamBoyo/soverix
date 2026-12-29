// SPDX-License-Identifier: AGPL-3.0-or-later

use crate::{
    acl,
    config::AdminConfig,
    middleware::auth::AuthContext,
    templates::{
        components::{
            alert::{AlertVariant, alert},
            badge::{BadgeVariant, badge},
            error_display::error_alert,
            form::{
                BUTTON_BASE_CLASS, Checkbox, FORM_INPUT_CLASS, FORM_LABEL_CLASS, FORM_SELECT_CLASS,
                FORM_TEXTAREA_CLASS, NumberField, PRIMARY_BUTTON_CLASS, SECONDARY_BUTTON_CLASS,
                csrf_input, danger_button, form_actions, secondary_button, secondary_button_link,
                select_chevron, submit_button,
            },
            page_container::{card_with_header, page_header_with_back},
        },
        layout::admin_layout,
        pages::soverix_hub::{SOVERIX_KEY, soverix_page_header},
    },
};
use maud::{Markup, PreEscaped, html};
use serde::Deserialize;
use time::{
    Date, Duration, Month, OffsetDateTime, PrimitiveDateTime, Time,
    format_description::{parse_borrowed, well_known::Rfc3339},
};

const TITLE: &str = "What's New";
pub const COVER_MAX_BYTES: usize = 8 * 1024 * 1024;
const SECTIONS_MAX: usize = 12;
const GAP_DAYS_MAX: u32 = 30;

/// The lists of `SoverixNewsConstants.ts`, with the color of each type. A test compares them.
const SECTION_TYPES: [(&str, &str, &str); 5] = [
    ("new", "New", "green"),
    ("improved", "Improved", "blue"),
    ("fixed", "Fixed", "amber"),
    ("important", "Important", "rose"),
    ("custom", "Own title", "violet"),
];
const COLORS: [(&str, &str, &str); 8] = [
    ("violet", "#6d28d9", "#c4b5fd"),
    ("blue", "#1d4ed8", "#93c5fd"),
    ("teal", "#115e59", "#5eead4"),
    ("green", "#166534", "#86efac"),
    ("amber", "#854d0e", "#fcd34d"),
    ("orange", "#9a3412", "#fdba74"),
    ("rose", "#be123c", "#fda4af"),
    ("slate", "#475569", "#cbd5e1"),
];

#[derive(Debug, Deserialize)]
pub struct NewsAdminState {
    pub enabled: bool,
    pub popup_gap_days: u32,
    pub server_version: Option<String>,
    pub entries: Vec<NewsEntry>,
}

#[derive(Clone, Debug, Default, Deserialize)]
pub struct NewsText {
    pub en: String,
    pub hu: Option<String>,
}

#[derive(Clone, Debug, Deserialize)]
pub struct NewsSection {
    #[serde(rename = "type")]
    pub kind: String,
    pub title: Option<NewsText>,
    pub color: Option<String>,
    pub body: NewsText,
}

/// The default is an entry that does not exist yet.
#[derive(Clone, Debug, Default, Deserialize)]
pub struct NewsEntry {
    pub id: String,
    pub status: String,
    pub publish_at: Option<String>,
    pub title: NewsText,
    pub intro: Option<NewsText>,
    pub cover_alt: Option<NewsText>,
    pub sections: Vec<NewsSection>,
    pub release: Option<String>,
    pub min_client_version: Option<String>,
    pub pinned: bool,
    pub instant: bool,
    pub source: String,
    pub cover_url: Option<String>,
}

impl NewsEntry {
    fn is_new(&self) -> bool {
        self.id.is_empty()
    }

    fn lacks_hungarian(&self) -> bool {
        let sections = self.sections.iter();
        std::iter::once(&self.title)
            .chain(&self.intro)
            .chain(&self.cover_alt)
            .chain(
                sections.flat_map(|section| std::iter::once(&section.body).chain(&section.title)),
            )
            .any(|text| text.hu.is_none())
    }

    /// Nobody has the client yet that this entry waits for.
    fn waits_for_release(&self, server_version: Option<&str>) -> bool {
        let version = |tag: &str| {
            let (date, release) = tag.split_once('.')?;
            Some((date.parse::<u32>().ok()?, release.parse::<u32>().ok()?))
        };
        let needed = self.min_client_version.as_deref().and_then(version);
        let served = server_version.and_then(version);
        matches!((needed, served), (Some(needed), Some(served)) if needed > served)
    }

    fn status_badge(&self) -> Markup {
        match self.status.as_str() {
            "published" => badge("Published", BadgeVariant::Success),
            "scheduled" => badge("Scheduled", BadgeVariant::Info),
            _ => badge("Draft", BadgeVariant::Default),
        }
    }
}

const LOCAL_MINUTE: &str = "[year]-[month]-[day]T[hour]:[minute]";

/// Hours ahead of UTC. Summer time lasts from the last Sunday of March to that of October, both at 01:00 UTC.
fn budapest_offset(utc: PrimitiveDateTime) -> Duration {
    let last_sunday = |month| {
        let end = Date::from_calendar_date(utc.year(), month, 31).unwrap_or(utc.date());
        let days = i64::from(end.weekday().number_days_from_sunday());
        PrimitiveDateTime::new(end - Duration::days(days), Time::MIDNIGHT) + Duration::HOUR
    };
    let summer = utc >= last_sunday(Month::March) && utc < last_sunday(Month::October);
    Duration::hours(if summer { 2 } else { 1 })
}

/// From the value of a date and time field to RFC 3339.
pub fn budapest_to_utc(local: &str) -> Option<String> {
    let minutes = local.get(..16)?;
    let local = PrimitiveDateTime::parse(minutes, &parse_borrowed::<2>(LOCAL_MINUTE).ok()?).ok()?;
    let summer = local - Duration::hours(2);
    let utc = if budapest_offset(summer) == Duration::hours(2) {
        summer
    } else {
        local - Duration::HOUR
    };
    utc.assume_utc().format(&Rfc3339).ok()
}

/// The value of a date and time field, and the time in Budapest and in UTC as a text.
fn budapest_time(timestamp: &str) -> Option<(String, String)> {
    let utc = OffsetDateTime::parse(timestamp, &Rfc3339).ok()?;
    let utc = PrimitiveDateTime::new(utc.date(), utc.time());
    let field = (utc + budapest_offset(utc))
        .format(&parse_borrowed::<2>(LOCAL_MINUTE).ok()?)
        .ok()?;
    let utc_time = utc
        .format(&parse_borrowed::<2>("[hour]:[minute]").ok()?)
        .ok()?;
    let text = format!("{} Budapest ({utc_time} UTC)", field.replace('T', " "));
    Some((field, text))
}

pub fn news_page(
    config: &AdminConfig,
    auth: &AuthContext,
    news: Option<&NewsAdminState>,
    csrf_token: &str,
) -> Markup {
    let can_edit = acl::has_permission(auth.acls(), acl::INSTANCE_CONFIG_UPDATE);
    let content = html! {
        div class="space-y-6" {
            (soverix_page_header(config, TITLE, "The window that tells users what changed, and opens by itself after a start"))
            @if let Some(news) = news {
                (entries_card(&config.base_path, news, can_edit))
                (switch_card(&config.base_path, news.enabled, can_edit, csrf_token))
                (gap_card(&config.base_path, news.popup_gap_days, can_edit, csrf_token))
                (about_card())
            } @else {
                (error_alert("Failed to load the entries"))
            }
        }
    };
    admin_layout(config, auth, TITLE, SOVERIX_KEY, None, content)
}

fn entries_card(base_path: &str, news: &NewsAdminState, can_edit: bool) -> Markup {
    card_with_header(
        "Entries",
        html! {
            div class="space-y-4" {
                @if can_edit {
                    (secondary_button_link("New entry", &format!("{base_path}/soverix-news/entries/new")))
                }
                @if news.entries.is_empty() {
                    p class="text-sm text-neutral-500" { "There is no entry yet." }
                } @else {
                    ul class="divide-y divide-neutral-200" {
                        @for entry in &news.entries {
                            li class="flex flex-wrap items-center gap-x-3 gap-y-1 py-3" {
                                a href={(base_path) "/soverix-news/entries/" (entry.id)}
                                    class="min-w-0 break-words font-medium text-sm text-brand-primary hover:underline" {
                                    (entry.title.en)
                                }
                                (entry.status_badge())
                                @if entry.pinned { (badge("Highlighted", BadgeVariant::Default)) }
                                @if entry.instant { (badge("Opens at once", BadgeVariant::Default)) }
                                @if entry.lacks_hungarian() { (badge("Hungarian text missing", BadgeVariant::Warning)) }
                                @if entry.waits_for_release(news.server_version.as_deref()) {
                                    (badge("Waits for a newer client", BadgeVariant::Warning))
                                }
                                p class="w-full text-xs text-neutral-500" {
                                    @if let Some((_, time)) = entry.publish_at.as_deref().and_then(budapest_time) { (time) }
                                    @else { "Not published" }
                                    @if let Some(release) = &entry.release { " · Release " (release) }
                                    @if entry.source == "release" { " · Added by the deploy" }
                                }
                            }
                        }
                    }
                }
            }
        },
    )
}

fn switch_card(base_path: &str, enabled: bool, can_edit: bool, csrf_token: &str) -> Markup {
    card_with_header(
        "Instance switch",
        html! {
            p class="mb-4 text-sm text-neutral-500" {
                @if enabled {
                    "What's New is on. Turning it off hides the menu item, the dot and the window. The entries are kept."
                } @else {
                    "What's New is off. Users see nothing of it. Staff can look at the drafts in the app."
                }
            }
            p class="mb-4 text-sm text-neutral-500" { "Open clients follow a change within an hour, or when they are reloaded." }
            @if can_edit {
                form method="post" action={(base_path) "/soverix-news/config"} {
                    (csrf_input(csrf_token))
                    input type="hidden" name="enabled" value=(!enabled);
                    @if enabled { (danger_button("Turn off")) } @else { (submit_button("Turn on")) }
                }
            }
        },
    )
}

fn gap_card(base_path: &str, days: u32, can_edit: bool, csrf_token: &str) -> Markup {
    card_with_header(
        "How often the window opens by itself",
        html! {
            form method="post" action={(base_path) "/soverix-news/config"} class="space-y-4" {
                (csrf_input(csrf_token))
                (NumberField {
                    name: "popup_gap_days",
                    label: "Days between two openings",
                    value: &days.to_string(),
                    min: Some(0),
                    max: Some(GAP_DAYS_MAX),
                    step: "1",
                    helper: Some("Until then a new entry only shows a dot. 0: it may open after every start. An entry that “opens at once” does not wait."),
                    placeholder: None,
                }.render())
                @if can_edit { (form_actions(submit_button("Save"))) }
            }
        },
    )
}

fn about_card() -> Markup {
    card_with_header(
        "How it works",
        html! {
            ul class="list-disc space-y-2 pl-5 text-sm text-neutral-500" {
                li { "The window opens only after a start, never during a call, while someone types, or over another window. All unread entries are in it together." }
                li { "For new users only that is unread what was published after they signed up. They find older entries under “Earlier news”." }
                li { "Users can turn the automatic opening off. Then they only get the dot, also for an entry that “opens at once”." }
                li { "A deploy adds the text of its release as a draft. It never publishes anything." }
                li { "To see the exact look, open What's New in the app with a staff account, and choose Drafts." }
            }
        },
    )
}

pub fn news_entry_page(
    config: &AdminConfig,
    auth: &AuthContext,
    news: &NewsAdminState,
    entry: &NewsEntry,
    csrf_token: &str,
) -> Markup {
    let can_edit = acl::has_permission(auth.acls(), acl::INSTANCE_CONFIG_UPDATE);
    let base = &config.base_path;
    let title = if entry.is_new() {
        "New entry"
    } else {
        "Edit entry"
    };
    let content = html! {
        div class="space-y-6" {
            (page_header_with_back(title, None, &format!("{base}/soverix-news"), Some(TITLE)))
            (entry_state(news, entry))
            div class="grid grid-cols-1 items-start gap-6 xl:grid-cols-2" {
                (editor_card(base, entry, can_edit, csrf_token))
                div class="space-y-6 xl:sticky xl:top-4" {
                    (preview_card(entry))
                    @if can_edit && !entry.is_new() {
                        (cover_card(base, entry, csrf_token))
                        (other_actions_card(base, entry, csrf_token))
                    }
                }
            }
        }
        style { (PreEscaped(PREVIEW_STYLE)) }
        script { (PreEscaped(EDITOR_SCRIPT)) }
    };
    admin_layout(config, auth, title, SOVERIX_KEY, None, content)
}

fn entry_state(news: &NewsAdminState, entry: &NewsEntry) -> Markup {
    html! {
        @if !entry.is_new() {
            div class="flex flex-wrap items-center gap-3 text-sm text-neutral-500" {
                (entry.status_badge())
                @if let Some((_, time)) = entry.publish_at.as_deref().and_then(budapest_time) { span { (time) } }
                @if !news.enabled { span { "What's New is turned off, users do not see any entry." } }
            }
            @if entry.lacks_hungarian() {
                (alert(AlertVariant::Warning, None, html! { "Some Hungarian text is missing. Hungarian users see the English text there." }))
            }
            @if entry.waits_for_release(news.server_version.as_deref()) {
                (alert(AlertVariant::Warning, None, html! {
                    "This server runs " (news.server_version.as_deref().unwrap_or_default())
                    ", so nobody has the client this entry is for. It appears for each user after the update."
                }))
            }
        }
    }
}

/// A text in both languages. The label is around the field, because sections repeat and cannot have fixed IDs.
fn text_pair(
    name: &str,
    label: &str,
    text: Option<&NewsText>,
    max: u32,
    rows: Option<u32>,
) -> Markup {
    let en = text.map(|text| text.en.as_str()).unwrap_or_default();
    let hu = text.and_then(|text| text.hu.as_deref()).unwrap_or_default();
    html! {
        div class="grid grid-cols-1 gap-4 md:grid-cols-2" {
            @for (lang, language, value) in [("en", "English", en), ("hu", "Hungarian", hu)] {
                label class="flex flex-col gap-2" {
                    span class=(FORM_LABEL_CLASS) { (label) " (" (language) ")" }
                    @if let Some(rows) = rows {
                        textarea name={(name) "_" (lang)} lang=(lang) rows=(rows) maxlength=(max) class=(FORM_TEXTAREA_CLASS) { (value) }
                    } @else {
                        input type="text" name={(name) "_" (lang)} lang=(lang) maxlength=(max) value=(value) class=(FORM_INPUT_CLASS);
                    }
                }
            }
        }
    }
}

fn choice(name: &str, label: &str, options: &[(&str, &str)], selected: &str) -> Markup {
    html! {
        label class="flex flex-col gap-2" {
            span class=(FORM_LABEL_CLASS) { (label) }
            span class="relative block" {
                select name=(name) class=(FORM_SELECT_CLASS) {
                    @for (value, text) in options {
                        option value=(value) selected[*value == selected] { (text) }
                    }
                }
                (select_chevron())
            }
        }
    }
}

fn section_fields(section: Option<&NewsSection>) -> Markup {
    let kind = section.map_or("new", |section| section.kind.as_str());
    let color = section
        .and_then(|section| section.color.as_deref())
        .unwrap_or("violet");
    let title = section.and_then(|section| section.title.as_ref());
    let tool = |action: &str, label: &str| {
        html! {
            button type="button" data-news-tool=(action)
                class="rounded-lg border border-neutral-300 px-2 py-1 text-sm text-neutral-700 hover:border-neutral-400" { (label) }
        }
    };
    html! {
        fieldset data-news-section class="space-y-4 rounded-lg border border-neutral-200 p-4" {
            legend class="px-1 font-medium text-sm text-neutral-900" { "Section" }
            div class="grid grid-cols-1 gap-4 md:grid-cols-2" {
                (choice("section_type", "Type", &SECTION_TYPES.map(|(key, label, _)| (key, label)), kind))
                div data-news-custom hidden[kind != "custom"] {
                    (choice("section_color", "Color", &COLORS.map(|(key, _, _)| (key, key)), color))
                }
            }
            div data-news-custom hidden[kind != "custom"] { (text_pair("section_title", "Section title", title, 60, None)) }
            (text_pair("section_body", "Text, Markdown", section.map(|section| &section.body), 4000, Some(7)))
            div class="flex flex-wrap gap-2" { (tool("up", "Move up")) (tool("down", "Move down")) (tool("remove", "Remove section")) }
        }
    }
}

fn version_field(name: &str, label: &str, value: Option<&str>, helper: &str) -> Markup {
    html! {
        label class="flex flex-col gap-2" {
            span class=(FORM_LABEL_CLASS) { (label) }
            input type="text" name=(name) value=(value.unwrap_or_default()) placeholder="20261229.5" class=(FORM_INPUT_CLASS);
            span class="text-xs text-neutral-500" { (helper) }
        }
    }
}

fn action_button(action: &str, label: &str, class: &str, confirm: Option<&str>) -> Markup {
    let onclick = confirm.map(|question| format!("return confirm('{question}')"));
    html! {
        button type="submit" name="action" value=(action) onclick=[onclick] class={(BUTTON_BASE_CLASS) " " (class)} { (label) }
    }
}

fn editor_card(base_path: &str, entry: &NewsEntry, can_edit: bool, csrf_token: &str) -> Markup {
    let id = if entry.is_new() { "new" } else { &entry.id };
    let published = entry.status == "published";
    let scheduled = entry
        .publish_at
        .as_deref()
        .filter(|_| !published)
        .and_then(budapest_time);
    card_with_header(
        "Content",
        html! {
            form id="news-editor" method="post" action={(base_path) "/soverix-news/entries/" (id)} class="space-y-6" {
                (csrf_input(csrf_token))
                fieldset disabled[!can_edit] class="space-y-6" {
                    (text_pair("title", "Title", Some(&entry.title), 120, None))
                    (text_pair("intro", "Introduction (optional)", entry.intro.as_ref(), 1000, Some(3)))
                    div data-news-sections data-max=(SECTIONS_MAX) class="space-y-4" {
                        @for section in &entry.sections { (section_fields(Some(section))) }
                        @if entry.sections.is_empty() { (section_fields(None)) }
                    }
                    button type="button" data-news-add class={(BUTTON_BASE_CLASS) " " (SECONDARY_BUTTON_CLASS)} { "Add section" }
                    (text_pair("cover_alt", "Description of the cover image for screen readers (optional)", entry.cover_alt.as_ref(), 300, None))
                    div class="grid grid-cols-1 gap-4 md:grid-cols-2" {
                        (version_field("release", "Release (optional)", entry.release.as_deref(), "The deploy adds no draft for a release that has an entry."))
                        (version_field("min_client_version", "Lowest client version (optional)", entry.min_client_version.as_deref(), "Older clients do not show the entry until they are updated."))
                    }
                    div class="space-y-2" {
                        (Checkbox { name: "pinned", value: "true", label: "Highlighted: always on top of the unread entries", checked: entry.pinned, enabled: can_edit }.render())
                        (Checkbox { name: "instant", value: "true", label: "Opens at once: does not wait for the days between two openings", checked: entry.instant, enabled: can_edit }.render())
                    }
                    @if can_edit {
                        @if published {
                            (form_actions(action_button("save", "Save changes", PRIMARY_BUTTON_CLASS, None)))
                            p class="text-xs text-neutral-500" { "Changes are live at once. Who has read the entry does not get it again." }
                        } @else {
                            div class="space-y-4 border-neutral-200 border-t pt-4" {
                                (form_actions(html! {
                                    (action_button("save", if scheduled.is_some() { "Save" } else { "Save draft" }, PRIMARY_BUTTON_CLASS, None))
                                    (action_button("publish", "Save and publish now", SECONDARY_BUTTON_CLASS, Some("Publish this entry now?")))
                                }))
                                div class="flex flex-wrap items-end gap-2" {
                                    label class="flex flex-col gap-2" {
                                        span class=(FORM_LABEL_CLASS) { "Appears at (Budapest time)" }
                                        input type="datetime-local" name="publish_at" value=[scheduled.as_ref().map(|(field, _)| field)] class=(FORM_INPUT_CLASS);
                                    }
                                    (action_button("schedule", "Save and schedule", SECONDARY_BUTTON_CLASS, None))
                                }
                            }
                        }
                    }
                }
                template data-news-template { (section_fields(None)) }
            }
        },
    )
}

fn preview_card(entry: &NewsEntry) -> Markup {
    let types = SECTION_TYPES.map(|(key, _, color)| (key, color));
    let palette = serde_json::json!({
        "types": types.into_iter().collect::<std::collections::BTreeMap<_, _>>(),
        "colors": COLORS.into_iter().map(|(key, light, dark)| (key, [light, dark])).collect::<std::collections::BTreeMap<_, _>>(),
    });
    card_with_header(
        "Preview",
        html! {
            div class="mb-4 flex flex-wrap gap-2" {
                @for (kind, value, label) in [("lang", "en", "English"), ("lang", "hu", "Hungarian"), ("theme", "dark", "Dark"), ("theme", "light", "Light")] {
                    button type="button" data-news-view=(kind) data-value=(value) aria-pressed=(value == "en" || value == "dark")
                        class="news-view rounded-lg border border-neutral-300 px-3 py-1 text-sm" { (label) }
                }
            }
            div id="news-preview" class="news-preview" data-palette=(palette) data-cover=[entry.cover_url.as_deref()] {}
            p class="mt-3 text-xs text-neutral-500" { "Follows what you type. The exact look is in the app: What's New, Drafts (staff only), after saving." }
        },
    )
}

fn cover_card(base_path: &str, entry: &NewsEntry, csrf_token: &str) -> Markup {
    let path = format!("{base_path}/soverix-news/entries/{}/cover", entry.id);
    card_with_header(
        "Cover image",
        html! {
            form method="post" enctype="multipart/form-data" action={(path) "?_csrf=" (csrf_token)} data-news-leaves class="space-y-3" {
                label class="flex flex-col gap-2" {
                    span class=(FORM_LABEL_CLASS) { "Image" }
                    input type="file" name="image" required accept="image/png,image/apng,image/jpeg,image/webp,image/gif,image/avif" class="text-sm";
                }
                p class="text-xs text-neutral-500" {
                    "PNG, JPG, WebP, GIF or AVIF, up to 8 MB, at least 640 pixels wide; 1600 by 600 looks best. Animated images stand still for users who reduce motion. The upload is saved at once."
                }
                (secondary_button(if entry.cover_url.is_some() { "Replace image" } else { "Upload image" }))
            }
            @if entry.cover_url.is_some() {
                form method="post" action={(path) "/remove"} data-news-leaves class="mt-3" {
                    (csrf_input(csrf_token))
                    (secondary_button("Remove image"))
                }
            }
        },
    )
}

fn other_actions_card(base_path: &str, entry: &NewsEntry, csrf_token: &str) -> Markup {
    let path = format!("{base_path}/soverix-news/entries/{}", entry.id);
    card_with_header(
        "Other actions",
        html! {
            div class="flex flex-wrap gap-2" {
                @if entry.status != "draft" {
                    form method="post" action={(path) "/unpublish"} data-news-leaves {
                        (csrf_input(csrf_token))
                        (secondary_button(if entry.status == "published" { "Take back to draft" } else { "Cancel the schedule" }))
                    }
                }
                form method="post" action={(path) "/delete"} onsubmit="return confirm('Delete this entry and its cover image for good?')" {
                    (csrf_input(csrf_token))
                    (danger_button("Delete entry"))
                }
            }
        },
    )
}

const PREVIEW_STYLE: &str = "
.news-view[aria-pressed=true]{background:#171717;color:#fff}
.news-preview{--bg:#1c1a1f;--fg:#f4f4f5;--line:#3a3740;background:var(--bg);color:var(--fg);border-radius:.5rem;padding:1.25rem;font-size:.9375rem;line-height:1.5;overflow-wrap:anywhere;max-height:44rem;overflow-y:auto}
.news-preview[data-theme=light]{--bg:#ebecf0;--fg:#202225;--line:#c9cbd2}
.news-preview h3{font-size:1.25rem;font-weight:700;margin-bottom:.5rem}
.news-preview img{width:100%;border-radius:.5rem;margin-bottom:.75rem}
.news-preview section{margin-top:1rem;padding-left:.75rem;border-left:2px solid var(--c)}
.news-preview h4{color:var(--c);font-weight:700}
.news-preview ul{list-style:disc;padding-left:1.25rem}
.news-preview code{border:1px solid var(--line);border-radius:.25rem;padding:0 .25rem;font-size:.875em}
.news-preview a{text-decoration:underline}
";

const EDITOR_SCRIPT: &str = r#"
(function () {
	var form = document.getElementById('news-editor');
	var view = document.getElementById('news-preview');
	if (!form || !view) return;
	var list = form.querySelector('[data-news-sections]');
	var add = form.querySelector('[data-news-add]');
	var palette = JSON.parse(view.dataset.palette);
	var names = {
		en: {new: 'New', improved: 'Improved', fixed: 'Fixed', important: 'Important'},
		hu: {new: 'Új', improved: 'Továbbfejlesztve', fixed: 'Javítva', important: 'Fontos'}
	};
	var lang = 'en', theme = 'dark', dirty = false;

	function escape(text) {
		return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
	}
	function inline(text) {
		return escape(text)
			.replace(/`([^`]+)`/g, '<code>$1</code>')
			.replace(/\[([^\]]+)\]\((https:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noreferrer noopener">$1</a>')
			.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
			.replace(/\*([^*]+)\*/g, '<em>$1</em>');
	}
	function markdown(text) {
		var html = '', open = false;
		text.split('\n').forEach(function (line) {
			var item = /^\s*[-*] (.*)$/.exec(line);
			if (Boolean(item) !== open) { html += open ? '</ul>' : '<ul>'; open = !open; }
			html += item ? '<li>' + inline(item[1]) + '</li>' : '<div>' + (inline(line) || '&nbsp;') + '</div>';
		});
		return open ? html + '</ul>' : html;
	}
	function text(root, name) {
		var own = root.querySelector('[name="' + name + '_' + lang + '"]').value.trim();
		return own || root.querySelector('[name="' + name + '_en"]').value.trim();
	}
	function sections() { return Array.prototype.slice.call(list.querySelectorAll('[data-news-section]')); }
	function render() {
		var html = '<h3>' + escape(text(form, 'title')) + '</h3>';
		if (view.dataset.cover) html += '<img alt="" src="' + escape(view.dataset.cover) + '">';
		var intro = text(form, 'intro');
		if (intro) html += markdown(intro);
		sections().forEach(function (section, index, all) {
			var type = section.querySelector('[name=section_type]').value;
			var custom = type === 'custom';
			section.querySelectorAll('[data-news-custom]').forEach(function (part) { part.hidden = !custom; });
			section.querySelector('legend').textContent = 'Section ' + (index + 1);
			section.querySelector('[data-news-tool=up]').disabled = index === 0;
			section.querySelector('[data-news-tool=down]').disabled = index === all.length - 1;
			var body = text(section, 'section_body');
			if (!body) return;
			var color = custom ? section.querySelector('[name=section_color]').value : palette.types[type];
			var title = custom ? text(section, 'section_title') : names[lang][type];
			html += '<section style="--c:' + palette.colors[color][theme === 'dark' ? 1 : 0] + '"><h4>' + escape(title) + '</h4>' + markdown(body) + '</section>';
		});
		view.innerHTML = html;
		view.dataset.theme = theme;
		view.lang = lang;
		if (add) add.hidden = sections().length >= Number(list.dataset.max);
	}
	function changed() { dirty = true; render(); }

	form.addEventListener('input', changed);
	form.addEventListener('click', function (event) {
		var button = event.target.closest('[data-news-tool]');
		if (!button) return;
		var section = button.closest('[data-news-section]');
		var tool = button.dataset.newsTool;
		if (tool === 'up' && section.previousElementSibling) section.after(section.previousElementSibling);
		if (tool === 'down' && section.nextElementSibling) section.before(section.nextElementSibling);
		if (tool === 'remove') {
			var filled = Array.prototype.some.call(section.querySelectorAll('textarea'), function (area) { return area.value.trim(); });
			if (filled && !window.confirm('Remove this section?')) return;
			section.remove();
		}
		changed();
	});
	if (add) add.addEventListener('click', function () {
		list.appendChild(form.querySelector('[data-news-template]').content.cloneNode(true));
		changed();
		sections().pop().querySelector('select').focus();
	});
	document.querySelectorAll('[data-news-view]').forEach(function (button) {
		button.addEventListener('click', function () {
			if (button.dataset.newsView === 'lang') lang = button.dataset.value; else theme = button.dataset.value;
			document.querySelectorAll('[data-news-view="' + button.dataset.newsView + '"]').forEach(function (other) {
				other.setAttribute('aria-pressed', String(other === button));
			});
			render();
		});
	});
	document.querySelectorAll('[data-news-leaves]').forEach(function (other) {
		other.addEventListener('submit', function (event) {
			if (dirty && !window.confirm('The text has changes that are not saved. Go on and lose them?')) {
				event.preventDefault();
				event.stopImmediatePropagation();
			}
		}, true);
	});
	render();
})();
"#;

#[cfg(test)]
mod tests {
    use super::*;

    fn entry(json: serde_json::Value) -> NewsEntry {
        let mut base = serde_json::json!({
            "id": "0b", "status": "draft", "publish_at": null, "title": {"en": "News", "hu": "Hírek"}, "intro": null,
            "cover_alt": null, "sections": [], "release": null, "min_client_version": null, "pinned": false,
            "instant": false, "source": "admin", "cover": null, "cover_url": null, "updated_at": "2026-12-29T00:00:00Z",
        });
        base.as_object_mut()
            .unwrap()
            .extend(json.as_object().unwrap().clone());
        serde_json::from_value(base).unwrap()
    }

    #[test]
    fn budapest_time_follows_summer_time() {
        let utc = |local| budapest_to_utc(local).unwrap();
        assert_eq!(utc("2026-12-31T10:00"), "2026-12-31T09:00:00Z");
        assert_eq!(utc("2027-07-01T10:00"), "2027-07-01T08:00:00Z");
        // Summer time starts on March 28 and ends on October 31 in 2027.
        assert_eq!(utc("2027-03-28T01:59"), "2027-03-28T00:59:00Z");
        assert_eq!(utc("2027-03-28T03:00"), "2027-03-28T01:00:00Z");
        assert_eq!(utc("2027-10-31T01:59"), "2027-10-30T23:59:00Z");
        assert_eq!(utc("2027-10-31T03:00"), "2027-10-31T02:00:00Z");
        assert_eq!(budapest_to_utc("tomorrow"), None);
        assert_eq!(budapest_to_utc("2027-02-30T10:00"), None);
        let (field, text) = budapest_time("2026-12-31T23:30:00.000Z").unwrap();
        assert_eq!(field, "2027-01-01T00:30");
        assert_eq!(text, "2027-01-01 00:30 Budapest (23:30 UTC)");
    }

    #[test]
    fn the_lists_match_the_shared_constants() {
        let constants = include_str!(
            "../../../../fluxer_common/js/fluxer-constants/src/SoverixNewsConstants.ts"
        );
        let block = |start: &str, end: &str| {
            let rest = constants.split(start).nth(1).expect("the list");
            rest.split(end).next().unwrap().to_owned()
        };
        let colors = COLORS
            .map(|(key, light, dark)| format!("\t{key}: {{light: '{light}', dark: '{dark}'}},\n"))
            .concat();
        assert_eq!(block("SOVERIX_NEWS_COLORS = {\n", "} as const"), colors);
        let types = SECTION_TYPES
            .map(|(key, _, _)| format!("'{key}'"))
            .join(", ");
        assert_eq!(block("SOVERIX_NEWS_SECTION_TYPES = [", "]"), types);
        let type_colors = SECTION_TYPES
            .map(|(key, _, color)| format!("\t{key}: '{color}',\n"))
            .concat();
        assert_eq!(block("SoverixNewsColor>> = {\n", "};"), type_colors);
        for limit in [
            format!("SECTIONS_MAX = {SECTIONS_MAX};"),
            format!("GAP_DAYS_MAX = {GAP_DAYS_MAX};"),
            "TITLE_MAX = 120;".to_owned(),
            "SECTION_TITLE_MAX = 60;".to_owned(),
            "INTRO_MAX = 1000;".to_owned(),
            "BODY_MAX = 4000;".to_owned(),
            "ALT_MAX = 300;".to_owned(),
            "COVER_MAX_BYTES = 8 * 1024 * 1024;".to_owned(),
        ] {
            assert!(constants.contains(&limit), "{limit}");
        }
    }

    #[test]
    fn warns_about_missing_texts_and_clients() {
        let section = |body| serde_json::json!({"sections": [{"type": "new", "title": null, "color": null, "body": body}]});
        assert!(!entry(section(serde_json::json!({"en": "a", "hu": "b"}))).lacks_hungarian());
        assert!(entry(section(serde_json::json!({"en": "a", "hu": null}))).lacks_hungarian());
        let waits = |needed: &str, server| {
            entry(serde_json::json!({"min_client_version": needed})).waits_for_release(server)
        };
        assert!(waits("20261229.10", Some("20261229.9")));
        assert!(!waits("20261229.9", Some("20261229.10")));
        assert!(!waits("20261229.9", None));
        assert!(!entry(serde_json::json!({})).waits_for_release(Some("20261229.9")));
    }

    #[test]
    fn the_buttons_depend_on_the_state() {
        let render =
            |entry: &NewsEntry, can| editor_card("/admin", entry, can, "csrf").into_string();
        let draft = render(&entry(serde_json::json!({})), true);
        for action in ["save", "publish", "schedule"] {
            assert!(draft.contains(&format!(r#"name="action" value="{action}""#)));
        }
        let published =
            serde_json::json!({"status": "published", "publish_at": "2026-12-29T09:00:00Z"});
        let live = render(&entry(published), true);
        assert!(live.contains(r#"value="save""#) && !live.contains(r#"value="publish""#));
        assert!(!render(&entry(serde_json::json!({})), false).contains(r#"type="submit""#));
        let new = render(&NewsEntry::default(), true);
        assert!(new.contains(r#"action="/admin/soverix-news/entries/new""#));
        let planned =
            serde_json::json!({"status": "scheduled", "publish_at": "2027-07-01T08:00:00Z"});
        assert!(render(&entry(planned), true).contains(r#"value="2027-07-01T10:00""#));
    }

    #[test]
    fn texts_are_escaped() {
        let evil = entry(serde_json::json!({
            "title": {"en": "<script>x</script>", "hu": null},
            "sections": [{"type": "custom", "title": {"en": "\"><b>", "hu": null}, "color": "teal", "body": {"en": "</textarea><i>", "hu": null}}],
        }));
        let page = editor_card("/admin", &evil, true, "csrf").into_string();
        assert!(!page.contains("<script>") && !page.contains("<b>") && !page.contains("<i>"));
    }
}
