Feature: User Authentication tests

  Background:
    Given User navigates to the application

  Scenario: Login should be success
    And User enter the valid username
    And User enter the valid password
    When User click on the login button
    Then Login should be success

  Scenario: Login should not be success
    Given User enter the valid username
    And User enter the password as "WrongPassword@123"
    When User click on the login button
    But Login should fail
