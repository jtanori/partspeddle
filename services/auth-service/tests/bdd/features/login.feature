Feature: User Login
  As a registered user
  I want to log into my account
  So that I can access the marketplace

  Background:
    Given the auth service is running
    And a verified user exists:
      | email                | password       |
      | buyer@example.com    | ValidPass123!  |

  Scenario: Successful login
    When I submit login with:
      | email             | password      |
      | buyer@example.com | ValidPass123! |
    Then the response status should be 200
    And the response should contain an "accessToken"
    And the response should contain a "refreshToken"
    And the user's "lastLoginAt" should be updated

  Scenario: Wrong password
    When I submit login with:
      | email             | password        |
      | buyer@example.com | WrongPassword!  |
    Then the response status should be 401
    And the response code should be "INVALID_CREDENTIALS"

  Scenario: Non-existent email
    When I submit login with:
      | email              | password      |
      | nobody@example.com | ValidPass123! |
    Then the response status should be 401
    And the response code should be "INVALID_CREDENTIALS"
    And the response time should be at least 100ms

  Scenario: Account locks after 5 failed attempts
    When I submit 5 login attempts with wrong password for "buyer@example.com"
    Then the user should be locked
    And subsequent login attempts should return 423
