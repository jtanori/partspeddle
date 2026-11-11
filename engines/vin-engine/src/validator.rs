//! VIN validation using the ISO 3779 standard.
//!
//! A VIN is 17 characters, no I/O/Q allowed, and has a checksum digit
//! at position 9 (position 8 in 0-indexed).

const VALID_CHARS: &str = "ABCDEFGHJKLMNPRSTUVWXYZ0123456789";
const WEIGHTS: [u32; 17] = [8, 7, 6, 5, 4, 3, 2, 10, 0, 9, 8, 7, 6, 5, 4, 3, 2];

pub fn validate(vin: &str) -> (bool, Vec<String>) {
    let mut errors = Vec::new();

    if vin.len() != 17 {
        errors.push(format!("VIN must be 17 characters (got {})", vin.len()));
        return (false, errors);
    }

    let upper = vin.to_uppercase();

    for (i, c) in upper.chars().enumerate() {
        if !VALID_CHARS.contains(c) {
            errors.push(format!("Invalid character '{}' at position {}", c, i + 1));
        }
    }

    if !errors.is_empty() {
        return (false, errors);
    }

    // Verify checksum
    if !verify_checksum(&upper) {
        errors.push("Checksum verification failed".to_string());
        return (false, errors);
    }

    (true, errors)
}

fn transliterate(c: char) -> u32 {
    match c {
        '0'..='9' => c.to_digit(10).unwrap(),
        'A' | 'J' => 1,
        'B' | 'K' | 'S' => 2,
        'C' | 'L' | 'T' => 3,
        'D' | 'M' | 'U' => 4,
        'E' | 'N' | 'V' => 5,
        'F' | 'W' => 6,
        'G' | 'P' | 'X' => 7,
        'H' | 'Y' => 8,
        'R' | 'Z' => 9,
        _ => 0,
    }
}

fn verify_checksum(vin: &str) -> bool {
    let sum: u32 = vin
        .chars()
        .enumerate()
        .map(|(i, c)| transliterate(c) * WEIGHTS[i])
        .sum();

    let remainder = sum % 11;
    let expected = if remainder == 10 { 'X' } else {
        char::from_digit(remainder, 10).unwrap_or('?')
    };

    vin.chars().nth(8).map(|c| c == expected).unwrap_or(false)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_valid_vin() {
        // Known-good VIN: 1HGBH41JXMN109186
        let (valid, errors) = validate("1HGBH41JXMN109186");
        assert!(valid, "Should be valid: {:?}", errors);
    }

    #[test]
    fn test_wrong_length() {
        let (valid, errors) = validate("SHORT");
        assert!(!valid);
        assert!(errors[0].contains("17 characters"));
    }

    #[test]
    fn test_invalid_character() {
        let (valid, errors) = validate("1HGBH41JXMI109186"); // I is invalid
        assert!(!valid);
        assert!(errors.iter().any(|e| e.contains("Invalid character")));
    }
}
