Feature: Password Reset
  As a user who forgot my password
  I want to reset it via email
  So that I can regain access

  Background:
    Given the auth service is running
    And a verified user exists with email "user@example.com"

  Scenario: Request password reset for existing user
    When I request a password reset for "user@example.com"
    Then the response status should be 204
    And a password reset email should be sent to "user@example.com"

  Scenario: Request password reset for non-existent email
    When I request a password reset for "ghost@example.com"
    Then the response status should be 204
    And no email should be sent
    And the response time should be comparable to the existing-user flow

  Scenario: Reset password with valid token
    Given a valid password reset token exists for "user@example.com"
    When I submit the token with new password "NewSecure123!"
    Then the response status should be 204
    And I should be able to login with "NewSecure123!"
    And all existing sessions for the user should be revoked

  Scenario: Reset password with expired token
    Given an expired password reset token exists
    When I submit the expired token
    Then the response status should be 400
    And the response code should be "INVALID_TOKEN"
