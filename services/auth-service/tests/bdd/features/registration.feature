Feature: User Registration
  As a potential user
  I want to register for a PartsPeddle account
  So that I can buy or sell auto parts

  Background:
    Given the auth service is running
    And the database is empty

  Scenario: Successful buyer registration
    When I submit a buyer registration with:
      | field         | value                   |
      | email         | juan@example.com        |
      | password      | SecurePass123!          |
      | firstName     | Juan                    |
      | lastName      | García                  |
      | country       | US                      |
      | preferredLang | ES                      |
      | acceptTerms   | true                    |
    Then the response status should be 201
    And a verification email should be sent to "juan@example.com"
    And the user should exist with email "juan@example.com"
    And the user's email should not yet be verified

  Scenario: Successful seller registration
    When I submit a seller registration with:
      | field                | value                     |
      | email                | yard@tjparts.mx           |
      | password             | YardPass123!              |
      | businessName         | TJ Auto Parts             |
      | businessPhone        | +526641234567             |
      | yardAddressLine1     | Blvd. Agua Caliente 1234  |
      | yardCity             | Tijuana                   |
      | yardState            | BC                        |
      | yardPostalCode       | 22014                     |
      | yardCountry          | MX                        |
      | preferredLang        | ES                        |
      | acceptTerms          | true                      |
      | acceptSellerAgreement| true                      |
    Then the response status should be 201
    And the seller profile should have verification status "PENDING"

  Scenario: Duplicate email rejected
    Given a user exists with email "existing@example.com"
    When I submit a buyer registration with email "existing@example.com"
    Then the response status should be 409
    And the response code should be "EMAIL_TAKEN"

  Scenario: Weak password rejected
    When I submit a buyer registration with password "weak"
    Then the response status should be 400
    And the response code should be "VALIDATION_ERROR"
