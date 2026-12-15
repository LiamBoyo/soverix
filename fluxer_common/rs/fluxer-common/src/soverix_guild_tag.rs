// SPDX-License-Identifier: AGPL-3.0-or-later

use serde::{Deserialize, Serialize};

/// The active guild tag of a user (Soverix). Stored as JSON text in `users.soverix_guild_tag`, written by
/// `fluxer_api/src/api/soverix_guild_tags/SoverixGuildTagSnapshot.ts`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SoverixGuildTag {
    pub guild_id: String,
    pub tag: String,
    pub badge: String,
    pub color: i32,
}

pub fn parse_soverix_guild_tag(stored: Option<&str>) -> Option<SoverixGuildTag> {
    stored.and_then(|text| serde_json::from_str(text).ok())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_the_stored_text_and_ignores_broken_values() {
        let stored = r#"{"guild_id":"42","tag":"ABC1","badge":"star","color":1122867}"#;
        let tag = parse_soverix_guild_tag(Some(stored)).expect("tag");
        assert_eq!(serde_json::to_string(&tag).expect("json"), stored);
        assert_eq!(parse_soverix_guild_tag(Some("{nope")), None);
        assert_eq!(parse_soverix_guild_tag(Some("{}")), None);
        assert_eq!(parse_soverix_guild_tag(None), None);
    }
}
