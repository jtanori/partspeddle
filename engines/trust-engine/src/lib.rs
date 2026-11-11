//! Trust scoring (Issue #11).
//!
//! Mirrors `services/dispute-service/src/lib/trust.ts` exactly; that module is
//! the tested reference and this crate is the high-throughput read path.

pub const MIN_TRUST_SCORE: i32 = 0;
pub const MAX_TRUST_SCORE: i32 = 1000;

pub const BASE_SCORE: i32 = 500;
pub const PER_BORDER_SCAN: i32 = 10;
pub const MAX_SCAN_BONUS: i32 = 300;
pub const PER_RESOLVED_DISPUTE: i32 = 15;
pub const OPEN_DISPUTE_PENALTY: i32 = 50;
pub const REFUNDED_DISPUTE_PENALTY: i32 = 100;
pub const PER_LATE_DAY_PENALTY: i32 = 5;
pub const MAX_LATE_PENALTY: i32 = 150;

pub const VERIFIED_BADGE_SCAN_THRESHOLD: i32 = 10;
pub const VERIFIED_BADGE_SCORE_THRESHOLD: i32 = 600;
pub const PLATINUM_SCAN_THRESHOLD: i32 = 50;
pub const PLATINUM_SCORE_THRESHOLD: i32 = 850;
pub const AT_RISK_SCORE_THRESHOLD: i32 = 400;

#[derive(Debug, Clone, Default)]
pub struct SellerSignals {
    pub border_scan_count: i32,
    pub avg_days_to_border: f64,
    pub promised_days_to_border: Option<f64>,
    pub open_disputes: i32,
    pub refunded_disputes: i32,
    pub won_disputes: i32,
    pub total_orders: i32,
}

impl SellerSignals {
    fn promised(&self) -> f64 {
        self.promised_days_to_border.unwrap_or(7.0)
    }

    fn non_negative(value: i32) -> i32 {
        value.max(0)
    }

    fn safe_days(value: f64) -> f64 {
        if value.is_finite() && value > 0.0 {
            value
        } else {
            0.0
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Badge {
    PlatinumYard,
    VerifiedYard,
    NewYard,
    AtRisk,
}

impl Badge {
    pub fn as_str(&self) -> &'static str {
        match self {
            Badge::PlatinumYard => "PLATINUM_YARD",
            Badge::VerifiedYard => "VERIFIED_YARD",
            Badge::NewYard => "NEW_YARD",
            Badge::AtRisk => "AT_RISK",
        }
    }

    pub fn is_verified(&self) -> bool {
        matches!(self, Badge::PlatinumYard | Badge::VerifiedYard)
    }
}

#[derive(Debug, Clone)]
pub struct TrustAssessment {
    pub score: i32,
    pub badge: Badge,
    pub is_verified: bool,
    pub dispute_rate: f64,
}

fn clamp(value: i32) -> i32 {
    value.clamp(MIN_TRUST_SCORE, MAX_TRUST_SCORE)
}

/// base + scan bonus + won-dispute bonus − open/refunded penalties − lateness.
pub fn calculate_trust_score(signals: &SellerSignals) -> i32 {
    let scans = SellerSignals::non_negative(signals.border_scan_count);
    let scan_bonus = (scans * PER_BORDER_SCAN).min(MAX_SCAN_BONUS);

    let won_bonus = SellerSignals::non_negative(signals.won_disputes) * PER_RESOLVED_DISPUTE;
    let open_penalty = SellerSignals::non_negative(signals.open_disputes) * OPEN_DISPUTE_PENALTY;
    let refund_penalty =
        SellerSignals::non_negative(signals.refunded_disputes) * REFUNDED_DISPUTE_PENALTY;

    let late_days = (SellerSignals::safe_days(signals.avg_days_to_border) - signals.promised())
        .max(0.0);
    let late_penalty = ((late_days as i32) * PER_LATE_DAY_PENALTY).min(MAX_LATE_PENALTY);

    clamp(BASE_SCORE + scan_bonus + won_bonus - open_penalty - refund_penalty - late_penalty)
}

pub fn dispute_rate(signals: &SellerSignals) -> f64 {
    if signals.total_orders <= 0 {
        return 0.0;
    }
    let disputed = signals.open_disputes.max(0) + signals.refunded_disputes.max(0);
    (disputed as f64 / signals.total_orders as f64).clamp(0.0, 1.0)
}

pub fn badge_for(score: i32, signals: &SellerSignals) -> Badge {
    if score < AT_RISK_SCORE_THRESHOLD {
        return Badge::AtRisk;
    }
    if signals.border_scan_count >= PLATINUM_SCAN_THRESHOLD && score >= PLATINUM_SCORE_THRESHOLD {
        return Badge::PlatinumYard;
    }
    if signals.border_scan_count >= VERIFIED_BADGE_SCAN_THRESHOLD
        && score >= VERIFIED_BADGE_SCORE_THRESHOLD
    {
        return Badge::VerifiedYard;
    }
    Badge::NewYard
}

pub fn assess_seller(signals: &SellerSignals) -> TrustAssessment {
    let score = calculate_trust_score(signals);
    let badge = badge_for(score, signals);
    TrustAssessment {
        score,
        badge,
        is_verified: badge.is_verified(),
        dispute_rate: dispute_rate(signals),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn signals() -> SellerSignals {
        SellerSignals::default()
    }

    #[test]
    fn new_seller_starts_at_base() {
        assert_eq!(calculate_trust_score(&signals()), BASE_SCORE);
    }

    #[test]
    fn border_scans_add_ten_points_each_and_cap() {
        let mut s = signals();
        s.border_scan_count = 10;
        assert_eq!(calculate_trust_score(&s), 600);

        s.border_scan_count = 1000;
        assert_eq!(
            calculate_trust_score(&s),
            BASE_SCORE + MAX_SCAN_BONUS
        );
    }

    #[test]
    fn open_disputes_hurt() {
        let mut s = signals();
        s.open_disputes = 2;
        assert_eq!(calculate_trust_score(&s), 400);
    }

    #[test]
    fn lateness_is_penalised_and_bounded() {
        let mut s = signals();
        s.avg_days_to_border = 9.0;
        assert_eq!(calculate_trust_score(&s), 490);

        s.avg_days_to_border = 500.0;
        assert_eq!(calculate_trust_score(&s), BASE_SCORE - MAX_LATE_PENALTY);
    }

    #[test]
    fn score_stays_in_bounds() {
        let mut s = signals();
        s.border_scan_count = 999;
        s.won_disputes = 999;
        assert_eq!(calculate_trust_score(&s), MAX_TRUST_SCORE);

        let mut bad = signals();
        bad.open_disputes = 99;
        bad.refunded_disputes = 99;
        assert_eq!(calculate_trust_score(&bad), MIN_TRUST_SCORE);
    }

    /// Acceptance: a yard with >10 scans earns the Verified badge.
    #[test]
    fn verified_badge_requires_scans_and_score() {
        let mut s = signals();
        s.border_scan_count = 11;
        assert_eq!(calculate_trust_score(&s), 610);
        assert_eq!(badge_for(610, &s), Badge::VerifiedYard);

        s.border_scan_count = 9;
        assert_eq!(badge_for(700, &s), Badge::NewYard);
    }

    #[test]
    fn platinum_and_at_risk_tiers() {
        let mut s = signals();
        s.border_scan_count = 50;
        assert_eq!(badge_for(850, &s), Badge::PlatinumYard);
        assert_eq!(badge_for(399, &s), Badge::AtRisk);
    }

    #[test]
    fn assessment_exposes_flag_and_rate() {
        let mut s = signals();
        s.border_scan_count = 11;
        s.total_orders = 10;
        s.open_disputes = 1;

        let a = assess_seller(&s);
        assert!(a.is_verified);
        assert!((a.dispute_rate - 0.1).abs() < f64::EPSILON);
    }
}
