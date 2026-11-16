@workflow
Feature: Workflow gates can fail
  Scenario: A test command that runs zero scenarios fails
    Given a package whose test:bdd matches no feature files
    When the test:bdd script runs
    Then the exit code is non-zero

  Scenario: A test command with a bound scenario succeeds
    Given a package whose test:bdd matches a working feature
    When the test:bdd script runs
    Then the exit code is zero

  Scenario: A deliberate non-closing PR does not warn about its closing decision
    Given a pull request body with the no-close marker and no closing keyword
    When the workflow guard evaluates it
    Then no missing-closing-keyword warning is emitted

  Scenario: An undeclared closing decision warns
    Given a pull request body without a closing decision
    When the workflow guard evaluates it
    Then a missing-closing-keyword warning is emitted

  Scenario: A dependency is proven by ancestry, not issue state
    Given a merge commit that is not an ancestor of HEAD
    When the dependency predicate runs
    Then the exit code is non-zero

  Scenario: An ancestor satisfies the dependency predicate
    Given a commit that is an ancestor of HEAD
    When the dependency predicate runs
    Then the exit code is zero
