/// Localized button labels for the four-step capture sequence, extracted from
/// PTCG Live's translation cache (`localization-cache/{monthly}/{locale}`).
/// Keys: `blog_loc_battle_log`, `deck_export`, `global_confirm`, `global_close`.
/// Matching is case-insensitive, so the mixed casing observed in the source
/// (some locales lowercase) is fine.
pub struct ButtonLabels {
    pub battle_log: &'static str,
    pub export: &'static str,
    pub confirm: &'static str,
    pub close: &'static str,
    pub export_copied: &'static str,
    pub victory: &'static str,
    pub defeat: &'static str,
    pub opponent_concede: &'static str,
    pub you_concede: &'static str,
    pub opponent_prizes: &'static str,
}

pub const BUTTON_LABELS: &[(&str, ButtonLabels)] = &[
    ("en",    ButtonLabels { battle_log: "Battle Log",  export: "Export",     confirm: "Confirm",    close: "close",    export_copied: "Export Copied!", victory: "Victory", defeat: "Defeat", opponent_concede: "Opponent conceded", you_concede: "You conceded", opponent_prizes: "Opponent took all of their Prize cards" }),
    ("de",    ButtonLabels { battle_log: "Kampf-Protokoll", export: "Exportieren", confirm: "Bestätigen", close: "Schließen", export_copied: "Export kopiert!", victory: "Sieg", defeat: "Niederlage", opponent_concede: "Gegner hat aufgegeben", you_concede: "Du hast aufgegeben", opponent_prizes: "Gegner hat alle seine Preiskarten genommen." }),
    ("es",    ButtonLabels { battle_log: "registro del combate", export: "Exportar", confirm: "confirmar", close: "cerrar", export_copied: "¡Información copiada!", victory: "victoria", defeat: "derrota", opponent_concede: "El rival se ha rendido", you_concede: "Te has rendido", opponent_prizes: "El rival ha cogido todas sus cartas de Premio" }),
    ("es_la", ButtonLabels { battle_log: "registro del combate", export: "Exportar", confirm: "confirmar", close: "cerrar", export_copied: "¡Información copiada!", victory: "victoria", defeat: "derrota", opponent_concede: "El rival se rindió", you_concede: "Te rendiste", opponent_prizes: "El rival tomó todas sus cartas de Premio" }),
    ("fr",    ButtonLabels { battle_log: "Journal de combat", export: "Exporter", confirm: "confirmer", close: "fermer", export_copied: "Export copié !", victory: "victoire", defeat: "défaite", opponent_concede: "L’adversaire a concédé la partie", you_concede: "Vous avez concédé la partie", opponent_prizes: "L’adversaire a récupéré toutes ses cartes Récompense" }),
    ("it",    ButtonLabels { battle_log: "registro lotta", export: "Esporta", confirm: "conferma", close: "chiudi", export_copied: "Esportazione copiata!", victory: "vittoria", defeat: "sconfitta", opponent_concede: "L’avversario ha concesso la vittoria", you_concede: "Hai concesso la vittoria all’avversario", opponent_prizes: "L’avversario ha preso tutte le sue carte Premio" }),
    ("ptbr",  ButtonLabels { battle_log: "Registro de Batalha", export: "Exportar", confirm: "confirmar", close: "fechar", export_copied: "Exportar copiado!", victory: "vitória", defeat: "derrota", opponent_concede: "O oponente se rendeu", you_concede: "Você se rendeu", opponent_prizes: "O oponente pegou todas as cartas de Prêmio" }),
];

/// Needle set for the "Battle Log" (open-panel) button across all locales.
pub fn battle_log_needles() -> Vec<String> {
    BUTTON_LABELS.iter().map(|(_, l)| l.battle_log.to_string()).collect()
}

/// Needle set for the "Export" button across all locales.
pub fn export_needles() -> Vec<String> {
    BUTTON_LABELS.iter().map(|(_, l)| l.export.to_string()).collect()
}

/// Needle set for the "Confirm" dialog button across all locales.
pub fn confirm_needles() -> Vec<String> {
    BUTTON_LABELS.iter().map(|(_, l)| l.confirm.to_string()).collect()
}

/// Needle set for the "close" (dismiss) button across all locales.
pub fn close_needles() -> Vec<String> {
    BUTTON_LABELS.iter().map(|(_, l)| l.close.to_string()).collect()
}

/// Needle set for the "Export Copied!" toast, the game's own positive
/// confirmation that the battle log reached the clipboard.
pub fn export_copied_needles() -> Vec<String> {
    BUTTON_LABELS.iter().map(|(_, l)| l.export_copied.to_string()).collect()
}

/// Needle set for the end-of-match result banner (e.g. "Opponent conceded",
/// "Victory", "Defeat", "Opponent took all of their Prize cards"). These render on
/// the results screen as the match concludes, letting the engine arm before the
/// Battle Log tab becomes available.
pub fn match_end_needles() -> Vec<String> {
    let mut out = Vec::new();
    for (_, l) in BUTTON_LABELS {
        out.push(l.victory.to_string());
        out.push(l.defeat.to_string());
        out.push(l.opponent_concede.to_string());
        out.push(l.you_concede.to_string());
        out.push(l.opponent_prizes.to_string());
    }
    out
}

/// A UI element with no text label, located as a fraction of the game window.
/// The PTCG Live window is fixed-size, so these fractions are stable across
/// runs and device pixel densities (they are applied to the *window* size, not
/// the captured frame).
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct RelativePoint {
    pub label: &'static str,
    pub x_frac: f32,
    pub y_frac: f32,
}

/// The Export and Close controls in the Battle Log drawer's top-right header are
/// icon-only (a document-with-arrow and a circle-X), so OCR cannot read them.
/// Their positions were measured from the live client: Export at ~0.962/0.066,
/// Close at ~0.987/0.065 of the 1280x748 window.
pub const DRAWER_ICONS: &[RelativePoint] = &[
    RelativePoint { label: "Export icon", x_frac: 0.9621, y_frac: 0.0662 },
    RelativePoint { label: "Close icon", x_frac: 0.9867, y_frac: 0.0648 },
];

/// The drawer Export icon, as a fraction of the game window.
pub fn export_icon() -> RelativePoint {
    DRAWER_ICONS[0]
}

/// The drawer Close icon, as a fraction of the game window.
pub fn close_icon() -> RelativePoint {
    DRAWER_ICONS[1]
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

    #[test]
    fn confirm_needles_cover_english_and_german() {
        let needles = confirm_needles();
        assert!(needles.iter().any(|n| n == "Confirm"));
        assert!(needles.iter().any(|n| n == "Bestätigen"));
    }

    #[test]
    fn close_needles_cover_english_and_french() {
        let needles = close_needles();
        assert!(needles.iter().any(|n| n == "close"));
        assert!(needles.iter().any(|n| n == "fermer"));
    }

    #[test]
    fn export_copied_needles_cover_english_and_german() {
        let needles = export_copied_needles();
        assert!(needles.iter().any(|n| n == "Export Copied!"));
        assert!(needles.iter().any(|n| n == "Export kopiert!"));
    }

    #[test]
    fn match_end_needles_cover_victory_and_concede() {
        let needles = match_end_needles();
        assert!(needles.iter().any(|n| n == "Victory"));
        assert!(needles.iter().any(|n| n == "Opponent conceded"));
        assert!(needles.iter().any(|n| n == "Sieg"));
        assert!(needles.iter().any(|n| n == "Gegner hat aufgegeben"));
    }

    #[test]
    fn every_locale_has_all_four_labels() {
        for (locale, labels) in BUTTON_LABELS {
            for (field, value) in [
                ("battle_log", labels.battle_log),
                ("export", labels.export),
                ("confirm", labels.confirm),
                ("close", labels.close),
                ("export_copied", labels.export_copied),
                ("victory", labels.victory),
                ("defeat", labels.defeat),
                ("opponent_concede", labels.opponent_concede),
                ("you_concede", labels.you_concede),
                ("opponent_prizes", labels.opponent_prizes),
            ] {
                assert!(!value.trim().is_empty(), "{locale} {field} must be non-empty");
            }
        }
    }
}
