/// Localized "Battle Log" and "Export" button labels, extracted from PTCG
/// Live's translation cache (`localization-cache/{monthly}/{locale}`), keys
/// `blog_loc_battle_log` and `deck_export`. Matching is case-insensitive, so
/// the mixed casing observed in the source (some locales lowercase) is fine.
pub struct ButtonLabels {
    pub battle_log: &'static str,
    pub export: &'static str,
}

pub const BUTTON_LABELS: &[(&str, ButtonLabels)] = &[
    ("en",    ButtonLabels { battle_log: "Battle Log", export: "Export" }),
    ("de",    ButtonLabels { battle_log: "Kampf-Protokoll", export: "Exportieren" }),
    ("es",    ButtonLabels { battle_log: "registro del combate", export: "Exportar" }),
    ("es_la", ButtonLabels { battle_log: "registro del combate", export: "Exportar" }),
    ("fr",    ButtonLabels { battle_log: "Journal de combat", export: "Exporter" }),
    ("it",    ButtonLabels { battle_log: "registro lotta", export: "Esporta" }),
    ("ptbr",  ButtonLabels { battle_log: "Registro de Batalha", export: "Exportar" }),
];

/// Needle set for the "Battle Log" (open-panel) button across all locales.
pub fn battle_log_needles() -> Vec<String> {
    BUTTON_LABELS.iter().map(|(_, l)| l.battle_log.to_string()).collect()
}

/// Needle set for the "Export" button across all locales.
pub fn export_needles() -> Vec<String> {
    BUTTON_LABELS.iter().map(|(_, l)| l.export.to_string()).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn battle_log_needles_cover_english_and_german() {
        let needles = battle_log_needles();
        assert!(needles.iter().any(|n| n == "Battle Log"));
        assert!(needles.iter().any(|n| n == "Kampf-Protokoll"));
    }

    #[test]
    fn export_needles_cover_english_and_spanish() {
        let needles = export_needles();
        assert!(needles.iter().any(|n| n == "Export"));
        assert!(needles.iter().any(|n| n == "Exportar"));
    }
}