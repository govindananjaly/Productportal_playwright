Feature: Create Product

  # All values (URL, login, product and vendor details) come from src/test/testdata/Productportal.json.

  # Test case 1 logs in and creates the product. It keeps the browser open (@keepSession)
  # so that test case 2 can continue on the saved product page.
  @keepSession
  Scenario: Create a product
    Given User navigates to the application
    And User enter the valid username
    And User enter the valid password
    When User click on the login button
    Then Login should be success
    When User navigates to the Create Product section
    And User clicks the Create Product button on the Shopping List Management page
    And User selects the product specification type from the test data
    And User clicks Proceed
    And User enters the product name from the test data in the Name field
    And User enters the description from the test data
    And User selects the category from the test data
    And User selects the category hierarchy from the test data
    And User selects the category manager from the test data
    And User selects the product type from the test data
    And User selects the required attributes from the test data
    And User selects the selling period from the test data
    And User enters the reason for development from the test data
    And User sets the Launch Date to the current date
    And User enters the status notes from the test data
    And User takes a full page screenshot
    And User clicks the Save button

  # Test cases 2 to 5 each continue in the browser left open by the one before (@continueSession),
  # so they must run in this order, and each only runs if the one before it passed.
  # The last one does not keep the session, so it closes the browser.
  @continueSession @keepSession
  Scenario: Hold Idea
    Given User opens the product that was created earlier
    When User clicks the "HOLD" button on the product page
    And User clicks the Confirm button on the dialog box
    Then the success message "Idea has been placed on hold successfully." should be displayed

  @continueSession @keepSession
  Scenario: Archive Idea
    Given User searches for the product from the test data in the "On Hold" tab and opens it
    When User clicks the "Archive IDEA" button on the product page
    And User clicks the Confirm button on the dialog box
    Then the success message "Archived Successfully" should be displayed

  @continueSession @keepSession
  Scenario: Reactivate Idea
    Given User searches for the product from the test data in the "Archived" tab and opens it
    When User clicks the "Reactivate idea" button on the product page
    Then the success message "This item has been reactivated on the shopping list" should be displayed

  @continueSession @keepSession
  Scenario: Proceed to Vendor Assessment
    Given User searches for the product from the test data in the "Active" tab and opens it
    When User navigates to the Vendor Information tab
    And User selects the New Vendor radio button
    And User enters the vendor details from the test data
    And User completes the required Logistics information from the test data
    And User completes the required Retail Structure information from the test data
    And User clicks Proceed to Vendor Assessment
