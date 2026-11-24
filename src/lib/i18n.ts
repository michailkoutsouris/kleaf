import { useSyncExternalStore } from "react";

// Language type
export type Language = "el" | "en";

// English translation strings
const englishTranslations = {
  // Layout/Navigation
  "Daily Till": "Daily Till",
  Dashboard: "Dashboard",
  Bills: "Bills",
  "Store Data": "Store Data",
  "Manage your business efficiently": "Manage your business efficiently",
  Settings: "Settings",
  "Dark mode": "Dark mode",
  "Light mode": "Light mode",
  "System theme": "System theme",

  // Authentication
  Login: "Login",
  Logout: "Logout",
  Username: "Username",
  "Username or Email": "Username or Email",
  Password: "Password",
  Email: "Email",
  "Enter your username": "Enter your username",
  "Enter your username or email": "Enter your username or email",
  "Enter your password": "Enter your password",
  "Remember me for 24 hours": "Remember me for 24 hours",
  "Logging in...": "Logging in...",
  "Login successful": "Login successful",
  "Welcome back!": "Welcome back!",
  "Invalid username or password": "Invalid username or password",
  "Too many login attempts": "Too many login attempts. Please wait 15 minutes.",
  "Too many requests":
    "Too many requests from your IP. Please try again in a few minutes.",
  "Login failed. Please try again.": "Login failed. Please try again.",
  "The service is temporarily unavailable. Your credentials were not rejected. Please try again later.":
    "The service is temporarily unavailable. Your credentials were not rejected. Please try again later.",
  "Contact administrator for account access":
    "Contact administrator for account access",
  "Login to your store account": "Login to your store account",
  "User Settings": "User Settings",
  "Keyboard shortcuts": "Keyboard shortcuts",
  "Hold the master key to reveal shortcuts, then press a key to jump.":
    "Hold the master key to reveal shortcuts, then press a key to jump.",
  "Master key": "Master key",
  "Saved on this device. With Cmd or Ctrl the tab letters start at E — the browser reserves Cmd/Ctrl+Q and W, so they can never be used.":
    "Saved on this device. With Cmd or Ctrl the tab letters start at E — the browser reserves Cmd/Ctrl+Q and W, so they can never be used.",
  "While held, number keys open the operations pages (top to bottom); D opens Dashboard and B opens the B.R.O. Agent.":
    "While held, number keys open the operations pages (top to bottom); D opens Dashboard and B opens the B.R.O. Agent.",
  "The letter row switches the current page's tabs, left to right.":
    "The letter row switches the current page's tabs, left to right.",
  "Backspace jumps back to the previous page; hold it to peek and release to snap back.":
    "Backspace jumps back to the previous page; hold it to peek and release to snap back.",
  "Account Information": "Account Information",
  "Store Name": "Store Name",
  "Store Tax ID": "Store Tax ID",
  "Business Profession": "Business Profession",
  "Business Address": "Business Address",
  "Change Password": "Change Password",
  "Current Password": "Current Password",
  "New Password": "New Password",
  "Confirm Password": "Confirm Password",
  "Password must be at least 8 characters long":
    "Password must be at least 8 characters long",
  "Password must contain at least one uppercase letter":
    "Password must contain at least one uppercase letter",
  "Password must contain at least one lowercase letter":
    "Password must contain at least one lowercase letter",
  "Password must contain at least one number":
    "Password must contain at least one number",
  "Password must contain at least one special character":
    "Password must contain at least one special character",
  "Current password is incorrect": "Current password is incorrect",
  "Password changed successfully": "Password changed successfully",
  "Session expired. Please login again.":
    "Session expired. Please login again.",
  "Last login": "Last login",
  Never: "Never",
  "Not Available": "Not Available",
  "No data": "No data",
  "First Name": "First Name",
  "Last Name": "Last Name",
  "Enter username": "Enter username",
  "Enter first name": "Enter first name",
  "Enter last name": "Enter last name",
  Profile: "Profile",
  "Changing your password will end all active sessions on other devices. You will need to log in again.":
    "Changing your password will end all active sessions on other devices. You will need to log in again.",
  "Confirm New Password": "Confirm New Password",
  "Enter current password": "Enter current password",
  "Use your current password to confirm":
    "Use your current password to confirm",
  "Enter new password": "Enter new password",
  "Choose a new strong password": "Choose a new strong password",
  "Confirm new password": "Confirm new password",
  "Repeat the new password": "Repeat the new password",
  "All password fields are required.": "All password fields are required.",
  "New passwords do not match.": "New passwords do not match.",
  "Password must be at least 10 characters and contain uppercase, lowercase, number, and special character.":
    "Password must be at least 10 characters and contain uppercase, lowercase, number, and special character.",
  Success: "Success",
  "Password changed successfully. Please log in again on all your devices.":
    "Password changed successfully. Please log in again on all your devices.",
  "Failed to change password.": "Failed to change password.",
  "Changing...": "Changing...",
  "Editing profile will end all active sessions if you change your username. You will need to log in again.":
    "Editing profile will end all active sessions if you change your username. You will need to log in again.",
  "Password Requirements": "Password Requirements",
  "At least 10 characters": "At least 10 characters",
  "At least one uppercase letter": "At least one uppercase letter",
  "At least one lowercase letter": "At least one lowercase letter",
  "At least one number": "At least one number",
  "At least one special character": "At least one special character",
  "Date of Birth": "Date of Birth",
  "Manage your profile information": "Manage your profile information",
  "Change profile photo": "Change profile photo",
  "Profile photo": "Profile photo",
  "No image uploaded yet": "No image uploaded yet",
  "Upload image": "Upload image",
  "Image link": "Image link",
  "Load image link": "Load image link",
  "https://example.com/photo.jpg": "https://example.com/photo.jpg",
  Zoom: "Zoom",
  "Save photo": "Save photo",
  "Avatar updated": "Avatar updated",
  "Avatar removed": "Avatar removed",
  "The profile photo has been saved.": "The profile photo has been saved.",
  "The profile photo has been removed.": "The profile photo has been removed.",
  "The profile photo could not be removed.":
    "The profile photo could not be removed.",
  "Couldn't load image": "Couldn't load image",
  "The image could not be loaded.": "The image could not be loaded.",
  "The avatar image could not be uploaded.":
    "The avatar image could not be uploaded.",
  "The avatar image could not be saved.":
    "The avatar image could not be saved.",
  "The avatar image could not be prepared.":
    "The avatar image could not be prepared.",
  "The avatar image could not be cached.":
    "The avatar image could not be cached.",
  "Avatar image could not be loaded": "Avatar image could not be loaded",
  "Please use a JPG, PNG, or WebP image.":
    "Please use a JPG, PNG, or WebP image.",
  "Please use an image smaller than 8 MB.":
    "Please use an image smaller than 8 MB.",
  "Please use a valid http or https image link.":
    "Please use a valid http or https image link.",
  "Please use a valid https image link.":
    "Please use a valid https image link.",
  "The image link could not be loaded.": "The image link could not be loaded.",
  "The image could not be decoded.": "The image could not be decoded.",
  "Image processing is not available in this browser.":
    "Image processing is not available in this browser.",
  "Enter your password to make changes to your account":
    "Enter your password to make changes to your account",
  "Password is required": "Password is required",
  "Username or Email is required": "Username or Email is required",
  "Username must be 4-20 characters, letters, numbers, hyphens and underscores only, no spaces":
    "Username must be 4-20 characters, letters, numbers, hyphens and underscores only, no spaces",
  "Please verify that you are human": "Please verify that you are human",
  "Verification failed. Please try again.":
    "Verification failed. Please try again.",
  Verify: "Verify",
  Verifying: "Verifying...",
  Saving: "Saving...",

  // Multi-Factor Authentication (MFA)
  "Security & Authentication": "Security & Authentication",
  "Protect your account with two-factor authentication":
    "Protect your account with two-factor authentication",
  "Two-Factor Authentication": "Two-Factor Authentication",
  "Your account is protected with 2FA": "Your account is protected with 2FA",
  "Add an extra layer of security to your account":
    "Add an extra layer of security to your account",
  "Authenticator App": "Authenticator App",
  "Configured and active": "Configured and active",
  Remove: "Remove",
  Update: "Update",
  "Backup Codes": "Backup Codes",
  "Backup Code": "Backup Code",
  "unused codes remaining": "unused codes remaining",
  "Recovery codes for account access": "Recovery codes for account access",
  Regenerate: "Regenerate",
  "Regenerate Backup Codes": "Regenerate Backup Codes",
  "Generating...": "Generating...",
  Continue: "Continue",
  "Loading...": "Loading...",
  "Verifying...": "Verifying...",
  Recreate: "Recreate",
  "Enable 2FA to secure your account with authenticator apps like Google Authenticator or Authy.":
    "Enable 2FA to secure your account with authenticator apps like Google Authenticator or Authy.",
  "Enable Two-Factor Authentication": "Enable Two-Factor Authentication",
  "Scan QR Code": "Scan QR Code",
  "Verify Code": "Verify Code",
  "Save Backup Codes": "Save Backup Codes",
  "Enter your password to continue": "Enter your password to continue",
  "Scan this QR code with your authenticator app":
    "Scan this QR code with your authenticator app",
  "Enter the 6-digit code from your app":
    "Enter the 6-digit code from your app",
  "Enter the 6-digit code from your authenticator app":
    "Enter the 6-digit code from your authenticator app",
  "Save these codes in a secure location":
    "Save these codes in a secure location",
  "iCal URL Placeholder": "https://www.airbnb.com/calendar/ical/...",
  "Password required": "Password required",
  "Failed to initialize MFA setup": "Failed to initialize MFA setup",
  "Setup failed": "Setup failed",
  "Please enter a valid 6-digit code": "Please enter a valid 6-digit code",
  "Two-factor authentication enabled successfully":
    "Two-factor authentication enabled successfully",
  "Authenticator app recreated successfully":
    "Authenticator app recreated successfully",
  "Invalid verification code": "Invalid verification code",
  "Verification failed": "Verification failed",
  "Server error. Please try again.": "Server error. Please try again.",
  "Invalid password": "Invalid password",
  "TOTP already enabled": "TOTP already enabled",
  "Password and verification code required":
    "Password and verification code required",
  "Two-factor authentication disabled": "Two-factor authentication disabled",
  "Failed to disable MFA": "Failed to disable MFA",
  "Enter your password to generate new backup codes:":
    "Enter your password to generate new backup codes:",
  "New backup codes generated": "New backup codes generated",
  "Failed to generate backup codes": "Failed to generate backup codes",
  "Too many verification attempts. Please try again later.":
    "Too many verification attempts. Please try again later.",
  "User not found": "User not found",
  "Invalid verification code format": "Invalid verification code format",
  "TOTP setup not initiated": "TOTP setup not initiated",
  "Valid 6-digit code required": "Valid 6-digit code required",
  "TOTP not enabled": "TOTP not enabled",
  "Failed to fetch MFA status": "Failed to fetch MFA status",
  "Failed to setup authenticator": "Failed to setup authenticator",
  "Failed to enable authenticator": "Failed to enable authenticator",
  "Failed to disable authenticator": "Failed to disable authenticator",
  Copied: "Copied",
  "All backup codes copied to clipboard":
    "All backup codes copied to clipboard",
  "Failed to load MFA settings": "Failed to load MFA settings",
  "Or enter this key manually:": "Or enter this key manually:",
  "I've scanned the code": "I've scanned the code",
  "Verification Code": "Verification Code",
  "Verify and Enable": "Verify and Enable",
  "Back to QR Code": "Back to QR Code",
  "Save these codes in a secure location. Each code can only be used once.":
    "Save these codes in a secure location. Each code can only be used once.",
  "Copy All Codes": "Copy All Codes",
  "I've Saved My Codes": "I've Saved My Codes",
  "Disable Two-Factor Authentication": "Disable Two-Factor Authentication",
  "Enter your password and current verification code to disable 2FA":
    "Enter your password and current verification code to disable 2FA",
  "Verify and Login": "Verify and Login",
  "Back to Login": "Back to Login",
  "Use Backup Code Instead": "Use Backup Code Instead",
  "Use Authenticator App Instead": "Use Authenticator App Instead",
  "Enter one of your backup codes": "Enter one of your backup codes",
  "Enter your verification code": "Enter your verification code",
  "Please enter a valid backup code (XXXX-XXXX)":
    "Please enter a valid backup code (XXXX-XXXX)",
  "Your account will be less secure without two-factor authentication":
    "Your account will be less secure without two-factor authentication",
  "Disabling...": "Disabling...",
  "Disable 2FA": "Disable 2FA",
  "Your New Backup Codes": "Your New Backup Codes",
  "Save these codes in a secure location. Your old codes are now invalid.":
    "Save these codes in a secure location. Your old codes are now invalid.",
  Done: "Done",
  "QR Code": "QR Code",

  // Dashboard
  "Overview of your business metrics": "Overview of your business metrics",
  "Total Bills": "Total Bills",
  "Bills from suppliers": "Bills from suppliers",
  "Outstanding payments": "Outstanding payments",
  "Unpaid bills amount": "Unpaid bills amount",
  "Today's Sales": "Today's Sales",
  "Total revenue today": "Total revenue today",
  "This Month": "This Month",
  "Monthly revenue": "Monthly revenue",
  "Cash on Hand": "Cash on Hand",
  "Available cash after base amount": "Available cash after base amount",
  "Store Information": "Store Information",
  "Store Details": "Store Details",

  // Bills Page
  "Manage your bills and suppliers": "Manage your bills and suppliers",
  "Add Bill": "Add Bill",
  "Add New Bill": "Add New Bill",
  "Edit Bill": "Edit Bill",
  "Bill Details": "Bill Details",
  "New Supplier": "New Supplier",
  Supplier: "Supplier",
  "Select supplier": "Select supplier",
  "Bill Date": "Bill Date",
  "Amount (€)": "Amount (€)",
  "Payment Status": "Payment Status",
  Unpaid: "Unpaid",
  "Partially paid": "Partially paid",
  "Partially Paid": "Partially Paid",
  "Fully Paid": "Fully Paid",
  "Paid Amount (€)": "Paid Amount (€)",
  Cancel: "Cancel",
  "New customer": "New customer",
  "New product / service": "New product / service",
  "New vehicle": "New vehicle",
  "New supplier": "New supplier",
  "New inventory item": "New inventory item",
  "New category": "New category",
  None: "None",
  "Save Bill": "Save Bill",
  "Supplier Name *": "Supplier Name *",
  "Tax ID *": "Tax ID *",
  Phone: "Phone",
  "Phone number": "Phone number",
  "Create Supplier": "Create Supplier",
  "Bill created": "Bill created",
  "The bill has been saved successfully.":
    "The bill has been saved successfully.",
  "Bill updated": "Bill updated",
  "Supplier created": "Supplier created",
  "New supplier has been added successfully.":
    "New supplier has been added successfully.",
  "Validation error": "Validation error",
  "Validation failed": "Validation failed",
  "Please fill in all required fields": "Please fill in all required fields",
  "Supplier name and tax ID are required":
    "Supplier name and tax ID are required",
  "Invalid tax ID format. Please use the format: 123456789":
    "Invalid tax ID format. Please use the format: 123456789",
  "Phone number must be exactly 10 digits":
    "Phone number must be exactly 10 digits",
  "Email must contain @ symbol": "Email must contain @ symbol",
  "Paid amount must be less than the full bill amount for partially paid status":
    "Paid amount must be less than the full bill amount for partially paid status",
  "Paid amount must be greater than 0 for partially paid status":
    "Paid amount must be greater than 0 for partially paid status",
  Date: "Date",
  Amount: "Amount",
  Paid: "Paid",
  Status: "Status",
  // removed duplicate: Remaining
  Actions: "Actions",
  "No bills found. Add your first bill to get started.":
    "No bills found. Add your first bill to get started.",
  "Bill deleted": "Bill deleted",
  bills: "bills",
  "The bill has been removed successfully.":
    "The bill has been removed successfully.",
  "Are you sure you want to delete this bill?":
    "Are you sure you want to delete this bill?",
  Suppliers: "Suppliers",
  Name: "Name",
  "Tax ID": "Tax ID",
  "No suppliers found. Add one when creating a bill.":
    "No suppliers found. Add one when creating a bill.",
  "Edit Supplier": "Edit Supplier",
  "Update Supplier": "Update Supplier",
  "Supplier updated": "Supplier updated",
  "The supplier has been updated successfully.":
    "The supplier has been updated successfully.",
  "Supplier deleted": "Supplier deleted",
  "The supplier has been removed successfully.":
    "The supplier has been removed successfully.",
  "Are you sure you want to delete this supplier?":
    "Are you sure you want to delete this supplier?",
  "Failed to delete supplier. Please try again.":
    "Failed to delete supplier. Please try again.",
  "Failed to save supplier. Please try again.":
    "Failed to save supplier. Please try again.",
  "Cannot delete supplier with existing bills":
    "Cannot delete supplier with existing bills",
  "Search bills (date, supplier, amount, status, etc.)":
    "Search bills (date, supplier, amount, status, etc.)",
  "No bills match your search.": "No bills match your search.",
  "Search suppliers (name, tax ID, phone, email)":
    "Search suppliers (name, tax ID, phone, email)",
  "No suppliers match your search.": "No suppliers match your search.",
  "Clear search": "Clear search",

  // Register Closure
  "Register Closure": "Register Closure",
  "Daily register reconciliation": "Daily register reconciliation",
  "Record and reconcile daily register closings against recorded sales.":
    "Record and reconcile daily register closings against recorded sales.",
  "Add Closure": "Add Closure",
  "Edit Closure": "Edit Closure",
  "New Register Closure": "New Register Closure",
  "Edit Register Closure": "Edit Register Closure",
  "Opening Cash": "Opening Cash",
  "Card Sales": "Card/Bank Sales",
  "Card/Bank Sales": "Card/Bank Sales",
  "Expected Card/Bank Sales": "Expected Card/Bank Sales",
  "Closing Cash": "Closing Cash",
  "Expected Sales": "Expected Sales",
  "Expected Cash": "Expected Cash",
  Declared: "Declared",
  Expected: "Expected",
  Variance: "Variance",
  Over: "Over",
  Short: "Short",
  Balanced: "Balanced",
  "Measured daily income": "Measured daily income",
  "Z total + unregistered cash": "Z total + unregistered cash",
  "To bank": "To bank",
  "Add a note explaining the cash drawer difference":
    "Add a note explaining the cash drawer difference",
  "Saving will record {{count}} reconciliation warning(s)":
    "Saving will record {{count}} reconciliation warning(s)",
  "Reconciliation Warnings": "Reconciliation Warnings",
  "Sales Total Mismatch": "Sales Total Mismatch",
  "Card/Bank Sales Mismatch": "Card/Bank Sales Mismatch",
  "Cash Total Mismatch": "Cash Total Mismatch",
  "The declared total sales do not match the recorded customer sales for this date.":
    "The declared total sales do not match the recorded customer sales for this date.",
  "The declared card/bank sales do not match the recorded card/bank customer sales for this date.":
    "The declared card/bank sales do not match the recorded card/bank customer sales for this date.",
  "The declared cash sales do not match the recorded cash customer sales for this date.":
    "The declared cash sales do not match the recorded cash customer sales for this date.",
  "The closing cash does not match the expected amount (opening cash + cash sales).":
    "The closing cash does not match the expected amount (opening cash + cash sales).",
  Reconciled: "Reconciled",
  Warnings: "Warnings",
  "No warnings": "No warnings",
  "Register closure saved": "Register closure saved",
  "Register closure saved successfully.":
    "Register closure saved successfully.",
  "Failed to save register closure.": "Failed to save register closure.",
  "Register closure deleted": "Register closure deleted",
  "Register closure deleted successfully.":
    "Register closure deleted successfully.",
  "Failed to delete register closure.": "Failed to delete register closure.",
  "A register closure already exists for this date":
    "A register closure already exists for this date",
  "Add your first register closure to start tracking daily reconciliation.":
    "Add your first register closure to start tracking daily reconciliation.",
  "Search by date or notes...": "Search by date or notes...",
  "Search by public ID, date or notes...":
    "Search by public ID, date or notes...",
  "register closures": "register closures",
  Reconciliation: "Reconciliation",
  "Opening cash at start of day": "Opening cash at start of day",
  "Total cash sales for the day": "Total cash sales for the day",
  "Total card/POS sales for the day": "Total card/bank sales for the day",
  "Counted cash in register at end of day":
    "Counted cash in register at end of day",
  "Register Closures": "Register Closures",
  "No register closures yet": "No register closures yet",
  "Total Entries": "Total Entries",
  "Total Cash Sales": "Total Cash Sales",
  "Total Declared Sales": "Total Declared Sales",
  "Total Card Sales": "Total Card/Bank Sales",
  "Total Cash Mismatch": "Total Cash Mismatch",
  "Delete register closure?": "Delete register closure?",
  "This action cannot be undone. The register closure record will be permanently deleted.":
    "This action cannot be undone. The register closure record will be permanently deleted.",
  "Amounts must be zero or positive.": "Amounts must be zero or positive.",
  "Cash sales, card sales and closing cash are required.":
    "Cash sales, card/bank sales and closing cash are required.",
  "Optional notes about this closure": "Optional notes about this closure",
  "Enter total to auto-fill the other": "Enter total to auto-fill the other",
  "Create your organization first to unlock register closure tracking.":
    "Create your organization first to unlock register closure tracking.",
  warning: "warning",
  "Show suggestions": "Show suggestions",
  "Show days with sales but no register closure record.":
    "Show days with sales but no register closure record.",
  Suggested: "Suggested",
  "Accept suggestion": "Accept suggestion",
  "Dismiss suggestion": "Dismiss suggestion",
  "Register closure created": "Register closure created",
  "Register closure created from sales data.":
    "Register closure created from sales data.",
  "Failed to create register closure.": "Failed to create register closure.",
  suggestions: "suggestions",

  // Sales Page
  "Track daily sales and cash register": "Track daily sales and cash register",
  "Add Sale": "Add Sale",
  "Record Daily Sale": "Record Daily Sale",
  "Edit Sale": "Edit Sale",
  "POS Sales (€)": "Card/Bank Sales (€)",
  "Sales through POS": "Sales through card/bank payments",
  "Cash Sales (€)": "Cash Sales (€)",
  "Sales with cash": "Sales with cash",
  "Register Balance (€)": "Register Balance (€)",
  "Total in register": "Total in register",
  "Save Sale": "Save Sale",
  "Sale recorded": "Sale recorded",
  "Daily sales data has been saved successfully.":
    "Daily sales data has been saved successfully.",
  "Sale updated": "Sale updated",
  "Please fill in all fields": "Please fill in all fields",
  "A sale entry already exists for this date. Only one entry per day is allowed.":
    "A sale entry already exists for this date. Only one entry per day is allowed.",
  "Update the sale information below": "Update the sale information below",
  "Enter the daily sales information": "Enter the daily sales information",
  "POS Sales": "Card/Bank Sales",
  "Cash Sales": "Cash Sales",
  "Total Sales": "Total Sales",
  "Total Sales (€)": "Total Sales (€)",
  "Register Balance": "Register Balance",
  "No sales records found. Add your first entry to get started.":
    "No sales records found. Add your first entry to get started.",
  "Sale deleted": "Sale deleted",
  "The sale record has been removed successfully.":
    "The sale record has been removed successfully.",
  "Are you sure you want to delete this sale record?":
    "Are you sure you want to delete this sale record?",
  "Search sales (date, amount, etc.)": "Search sales (date, amount, etc.)",
  "Search sales (customer, company, amount, date, etc.)":
    "Search sales (customer, company, amount, date, etc.)",
  "No sales records match your search.": "No sales records match your search.",
  "Unknown customer": "Unknown customer",
  "Invalid customer selected": "Invalid customer selected",

  // Settings Page
  "Configure your application settings": "Configure your application settings",
  "Cash Register Settings": "Cash Register Settings",
  "Set the base amount that always stays in the register":
    "Set the base amount that always stays in the register",
  "Base Register Amount (€)": "Base Register Amount (€)",
  "This amount will be subtracted from the register balance in calculations":
    "This amount will be subtracted from the register balance in calculations",
  "Save Settings": "Save Settings",
  "Settings saved": "Settings saved",
  "Your settings have been updated successfully.":
    "Your settings have been updated successfully.",

  // 404 Page
  "404": "404",
  "Oops! Page not found": "Oops! Page not found",
  "Return to Home": "Return to Home",
  "Go Back": "Go Back",

  // Status badges
  UNPAID: "UNPAID",
  "PARTIALLY PAID": "PARTIALLY PAID",
  PAID: "PAID",

  // App Information
  "About LM Korvin": "About LM Korvin",
  "Application information and version details":
    "Application information and version details",
  Version: "Version",
  Author: "Author",
  "Developed by": "Developed by",
  "LM Korvin team": "LM Korvin team",

  // Display Settings
  "Display Settings": "Display Settings",
  "Customize the appearance of the application":
    "Customize the appearance of the application",
  Theme: "Theme",
  Light: "Light",
  Dark: "Dark",
  "Choose your preferred color scheme": "Choose your preferred color scheme",
  Language: "Language",
  "Select your preferred language": "Select your preferred language",

  // Cash Variance
  "Απόκλιση Μετρητών": "Cash Variance",
  "All time cash variance": "All time cash variance",
  "All time income": "All time income",
  "Total store revenue": "Total store revenue",

  // Charts
  "Sales Trend": "Sales Trend",
  "Last 30 days": "Last 30 days",
  "Bills Status": "Bills Status",
  "Payment distribution": "Payment distribution",
  "Payment Methods": "Payment Methods",
  "POS vs Cash vs Cash Variance payments - Per 1 Month":
    "POS vs Cash vs Cash Variance payments - Per 1 Month",
  "Revenue Comparison": "Revenue Comparison",
  "Monthly revenue over time": "Monthly revenue over time",
  "Top Suppliers": "Top Suppliers",
  "By bill amount": "By bill amount",
  POS: "POS",
  Cash: "Cash",
  "Cash Variance": "Cash Variance",
  "1 Month": "1 Month",
  "3 Months": "3 Months",
  "6 Months": "6 Months",
  "12 Months": "12 Months",
  "All Time": "All Time",
  "Revenue by day of week": "Revenue by day of week",
  Spring: "Spring",
  Summer: "Summer",
  Fall: "Fall",
  Winter: "Winter",
  "Payments Made": "Payments Made",
  "Outstanding Balance": "Outstanding Balance",
  Average: "Average",
  Total: "Total",
  Revenue: "Revenue",
  Sunday: "Sunday",
  Monday: "Monday",
  Tuesday: "Tuesday",
  Wednesday: "Wednesday",
  Thursday: "Thursday",
  Friday: "Friday",
  Saturday: "Saturday",
  "Total Cash Variance": "Total Cash Variance",
  "Paid So Far": "Paid So Far",
  "vs Yesterday": "vs Yesterday",
  "vs Last Month": "vs Last Month",

  // Error messages
  Error: "Error",
  "Couldn't save changes": "Couldn't save changes",
  "Couldn't delete": "Couldn't delete",
  "Couldn't connect": "Couldn't connect",
  "Couldn't load data": "Couldn't load data",
  "Something went wrong": "Something went wrong",
  "Changes saved": "Changes saved",
  "Credential saved": "Credential saved",
  "Credential removed": "Credential removed",
  "Gmail disconnected": "Gmail disconnected",
  "Passkey added": "Passkey added",
  "Passkey removed": "Passkey removed",
  "Session revoked": "Session revoked",
  "Sessions revoked": "Sessions revoked",
  "Account linked": "Account linked",
  "Account unlinked": "Account unlinked",
  "MFA enabled": "MFA enabled",
  "MFA disabled": "MFA disabled",
  "Codes regenerated": "Codes regenerated",
  "Member updated": "Member updated",
  "Invite sent": "Invite sent",
  "Organization updated": "Organization updated",
  "Failed to save bill. Please try again.":
    "Failed to save bill. Please try again.",
  "Failed to create supplier. Please try again.":
    "Failed to create supplier. Please try again.",
  "Failed to save sale. Please try again.":
    "Failed to save sale. Please try again.",
  "Failed to delete bill. Please try again.":
    "Failed to delete bill. Please try again.",
  "Failed to delete sale. Please try again.":
    "Failed to delete sale. Please try again.",
  "Failed to save settings. Please try again.":
    "Failed to save settings. Please try again.",
  "Failed to load data. Please refresh the page.":
    "Failed to load data. Please refresh the page.",
  "Failed to load customer sales. Please try again.":
    "Failed to load customer sales. Please try again.",
  "Network error. Please check your connection.":
    "Network error. Please check your connection.",

  // Delete Confirmation Dialog
  Delete: "Delete",
  Deleting: "Deleting",
  Send: "Send",
  Sending: "Sending",
  "Delete Bill": "Delete Bill",
  "Delete Supplier": "Delete Supplier",
  "Delete Sale": "Delete Sale",
  "This action cannot be undone.": "This action cannot be undone.",
  "This supplier will be permanently deleted. This action cannot be undone.":
    "This supplier will be permanently deleted. This action cannot be undone.",
  "This item will be permanently deleted along with its stock history. This action cannot be undone.":
    "This item will be permanently deleted along with its stock history. This action cannot be undone.",
  "This category will be permanently deleted. Items in this category won't be affected.":
    "This category will be permanently deleted. Items in this category won't be affected.",
  "This customer and their history will be permanently deleted. This action cannot be undone.":
    "This customer and their history will be permanently deleted. This action cannot be undone.",
  "This booking will be permanently deleted. This action cannot be undone.":
    "This booking will be permanently deleted. This action cannot be undone.",
  "This passkey will be permanently removed. You won't be able to use it to sign in.":
    "This passkey will be permanently removed. You won't be able to use it to sign in.",
  "Couldn't download": "Couldn't download",
  "Couldn't disconnect": "Couldn't disconnect",
  "Are you sure you want to delete this supplier? This action cannot be undone.":
    "Are you sure you want to delete this supplier? This action cannot be undone.",
  "This action cannot be undone. The bill will be permanently deleted.":
    "This action cannot be undone. The bill will be permanently deleted.",
  "This action cannot be undone. The supplier will be permanently deleted.":
    "This action cannot be undone. The supplier will be permanently deleted.",
  "This action cannot be undone. The sale record will be permanently deleted.":
    "This action cannot be undone. The sale record will be permanently deleted.",

  // Data Backup & Restore
  "Data Management": "Data Management",
  "Backup and restore your store data": "Backup and restore your store data",
  Export: "Export",
  "Export Data": "Export Data",
  "Export all store data to a backup file":
    "Export all store data to a backup file",
  Import: "Import",
  "Import Data": "Import Data",
  "Import backup file and restore store data":
    "Import backup file and restore store data",
  "Delete All Data": "Delete All Data",
  "Delete all store data permanently": "Delete all store data permanently",
  "Delete Organization": "Delete Organization",
  "Delete this organization and all associated data permanently":
    "Delete this organization and all associated data permanently",
  "Exporting data...": "Exporting data...",
  "Please wait while we prepare your backup":
    "Please wait while we prepare your backup",
  "Data exported successfully": "Data exported successfully",
  "Your store data has been saved to a backup file (.lmkorvin)":
    "Your store data has been saved to a backup file (.lmkorvin)",
  "Failed to export data": "Failed to export data",
  "Importing data...": "Importing data...",
  "Please wait while we restore your backup":
    "Please wait while we restore your backup",
  "Data imported successfully": "Data imported successfully",
  "Deleting data...": "Deleting data...",
  "All store data has been restored": "All store data has been restored",
  "Failed to import data": "Failed to import data",
  "Select a backup file (.lmkorvin) to restore":
    "Select a backup file (.lmkorvin) to restore",
  "Drop file here or click to browse": "Drop file here or click to browse",
  "Select backup file": "Select backup file",
  "Confirm Delete All Data": "Confirm Delete All Data",
  "Confirm Delete Organization": "Confirm Delete Organization",
  "This will permanently delete all bills, suppliers, and sales data":
    "This will permanently delete all bills, suppliers, and sales data",
  "This permanently deletes ALL of this organization's data — customers, products & services, inventory, sales, invoices, vehicles, appointments, and everything else. Your organization settings are kept.":
    "This permanently deletes ALL of this organization's data — customers, products & services, inventory, sales, invoices, vehicles, appointments, and everything else. Your organization settings are kept.",
  "This will permanently delete the organization, its members, invitations, and all associated business data":
    "This will permanently delete the organization, its members, invitations, and all associated business data",
  "This action is not reversible without a backup":
    "This action is not reversible without a backup",
  "Delete Only": "Delete Only",
  "Download Backup": "Download Backup",
  "Delete & Download Backup": "Delete & Download Backup",
  "Deleting all data...": "Deleting all data...",
  "Creating backup before deletion...": "Creating backup before deletion...",
  "Creating backup before organization deletion...":
    "Creating backup before organization deletion...",
  "Please wait while we secure your data":
    "Please wait while we secure your data",
  "Creating backup before restoration...":
    "Creating backup before restoration...",
  "Please wait while we backup your current data":
    "Please wait while we backup your current data",
  "All data deleted": "All data deleted",
  "Your store data has been deleted permanently":
    "Your store data has been deleted permanently",
  "Organization deleted": "Organization deleted",
  "The organization and all associated data have been deleted permanently":
    "The organization and all associated data have been deleted permanently",
  "I understand this action is permanent and cannot be undone without a backup":
    "I understand this action is permanent and cannot be undone without a backup",
  "I have backed up my data": "I have backed up my data",
  "Backup downloaded": "Backup downloaded",
  "Your backup has been saved and is also available on the server":
    "Your backup has been saved and is also available on the server",
  "Failed to delete data": "Failed to delete data",
  "Failed to delete organization": "Failed to delete organization",
  "Invalid backup file": "Invalid backup file",
  "The file must be a valid backup file (.lmkorvin)":
    "The file must be a valid backup file (.lmkorvin)",
  "File too large": "File too large",
  "The backup file must be smaller than 40MB":
    "The backup file must be smaller than 40MB",

  // Validation error messages
  "Supplier name is required": "Supplier name is required",
  "Supplier name must be at least 2 characters":
    "Supplier name must be at least 2 characters",
  "Supplier name must not exceed 100 characters":
    "Supplier name must not exceed 100 characters",
  "Tax ID is required": "Tax ID is required",
  "Tax ID must be exactly 9 digits": "Tax ID must be exactly 9 digits",
  "Tax ID must be at least 6 characters":
    "Tax ID must be at least 6 characters",
  "Tax ID must not exceed 30 characters":
    "Tax ID must not exceed 30 characters",
  "Invalid Tax ID format. Supports international formats (Greece, EU, USA, Australia, etc.)":
    "Invalid Tax ID format. Supports international formats (Greece, EU, USA, Australia, etc.)",
  "Phone number must be exactly 10 digits or empty":
    "Phone number must be exactly 10 digits or empty",
  "Email must be valid or empty": "Email must be valid or empty",
  "Supplier ID is required": "Supplier ID is required",
  "Bill date is required": "Bill date is required",
  "Bill date must be a valid ISO date": "Bill date must be a valid ISO date",
  "Bill amount is required": "Bill amount is required",
  "Bill amount must be greater than 0": "Bill amount must be greater than 0",
  "Bill amount must not exceed 999,999.99 euros":
    "Bill amount must not exceed 999,999.99 euros",
  "Paid amount must be greater than 0 for partially paid or paid status":
    "Paid amount must be greater than 0 for partially paid or paid status",
  "Paid amount cannot be greater than the bill amount":
    "Paid amount cannot be greater than the bill amount",
  "Paid amount must be less than the bill amount for partially paid status":
    "Paid amount must be less than the bill amount for partially paid status",
  "Paid amount must equal the bill amount for paid status":
    "Paid amount must equal the bill amount for paid status",
  "Bill status is required": "Bill status is required",
  "Sale date is required": "Sale date is required",
  "Sale date must be a valid ISO date": "Sale date must be a valid ISO date",
  "POS amount is required": "POS amount is required",
  "POS amount must be greater than or equal to 0":
    "POS amount must be greater than or equal to 0",
  "POS amount must not exceed 999,999.99 euros":
    "POS amount must not exceed 999,999.99 euros",
  "Cash amount is required": "Cash amount is required",
  "Cash amount must be greater than or equal to 0":
    "Cash amount must be greater than or equal to 0",
  "Cash amount must not exceed 999,999.99 euros":
    "Cash amount must not exceed 999,999.99 euros",
  "Register amount is required": "Register amount is required",
  "Register amount must be greater than or equal to 0":
    "Register amount must be greater than or equal to 0",
  "Register amount must not exceed 999,999.99 euros":
    "Register amount must not exceed 999,999.99 euros",

  // Welcome & Greetings
  "Good morning": "Good morning",
  "Good afternoon": "Good afternoon",
  "Good evening": "Good evening",

  // Services
  Services: "Services",
  Operations: "Operations",
  "All Services": "All Services",
  "Explore upcoming features and services":
    "Explore upcoming features and services",
  "Explore Services": "Explore Services",
  "View Details": "View Details",
  "Coming Soon": "Coming Soon",
  "More features are being developed": "More features are being developed",
  "Under Development": "Under Development",
  "This feature is currently being developed and will be available soon":
    "This feature is currently being developed and will be available soon",
  "Expected release: Coming updates": "Expected release: Coming updates",
  "Pin operation to sidebar": "Pin operation to sidebar",
  "Unpin operation from sidebar": "Unpin operation from sidebar",
  "Star operations to pin them here.": "Star operations to pin them here.",

  // Accommodation
  Accommodation: "Accommodation",
  "Manage Airbnb/Booking.com bookings and tax submissions":
    "Manage Airbnb/Booking.com bookings and tax submissions",
  "Total Bookings": "Total Bookings",
  "Pending Tax Submissions": "Pending Tax Submissions",
  "Environment Tax": "Environment Tax",
  Bookings: "Bookings",
  "View and manage your accommodation bookings":
    "View and manage your accommodation bookings",
  Platform: "Platform",
  Airbnb: "Airbnb",
  "Booking.com": "Booking.com",
  VRBO: "VRBO",
  "Guest Name": "Guest Name",
  "Check-in": "Check-in",
  "Check-out": "Check-out",
  Nights: "Nights",
  Tax: "Tax",
  Confirmed: "Confirmed",
  Active: "Active",
  Pending: "Pending",
  // removed duplicate: Completed
  "Move to Active": "Move to Active",
  "Move to Pending": "Move to Pending",
  "Income Submitted": "Income Submitted",
  "Tax Submitted": "Tax Submitted",
  Cancelled: "Cancelled",
  "Submit Tax": "Submit Tax",
  "Booking Actions": "Booking Actions",
  Downloading: "Downloading",
  Guest: "Guest",
  Country: "Country",
  "Select a country": "Select a country",
  "Search country": "Search country",
  "No country found": "No country found",
  "Clear country": "Clear country",
  "Net Earnings": "Net Earnings",
  "Submit to myDATA": "Submit to myDATA",
  "Submit Earnings to myDATA": "Submit Earnings to myDATA",
  "Submit Tax to myDATA": "Submit Tax to myDATA",
  "Submit Income to myDATA": "Submit Income to myDATA",
  Submitted: "Submitted",
  "Not Submitted": "Not Submitted",
  "All Months": "All Months",
  "Last Month": "Last Month",
  "Last 3 Months": "Last 3 Months",
  "Total Revenue": "Total Revenue",
  "Total Amount": "Total Amount",
  Property: "Property",
  "Try adjusting your search query": "Try adjusting your search query",
  "Download Tax Receipt": "Download Tax Receipt",

  // Booking Details & Financial Fields
  "Listing Name": "Listing Name",
  "Property Name": "Property Name",
  "Booking ID": "Booking ID",
  "Confirmation Code": "Confirmation Code",
  "Guest Tax ID": "Guest Tax ID",
  "Guest VAT Number": "Guest VAT Number",
  "Total Paid by Guest": "Total Paid by Guest",
  "Guest Service Fee": "Guest Service Fee",
  "Host Service Fee": "Host Service Fee",
  "Host Earnings": "Host Earnings",
  "Gross Revenue": "Gross Revenue",
  "Room Price": "Room Price",
  "Net Amount": "Net Amount",
  "Add Booking": "Add Booking",
  "Edit Booking": "Edit Booking",
  "Update booking details": "Update booking details",
  "Add a new booking to your accommodation service":
    "Add a new booking to your accommodation service",
  "Delete Booking": "Delete Booking",
  "Save Booking": "Save Booking",
  "Update Booking": "Update Booking",
  "Booking saved": "Booking saved",
  "Booking updated": "Booking updated",
  "Booking deleted": "Booking deleted",
  "The booking has been saved successfully.":
    "The booking has been saved successfully.",
  "The booking has been updated successfully.":
    "The booking has been updated successfully.",
  "The booking has been removed successfully.":
    "The booking has been removed successfully.",
  "Customer, catalog, and sales records will sync automatically.":
    "Customer, catalog, and sales records will sync automatically.",
  "Are you sure you want to delete this booking?":
    "Are you sure you want to delete this booking?",
  "Failed to save booking. Please try again.":
    "Failed to save booking. Please try again.",
  "Failed to delete booking. Please try again.":
    "Failed to delete booking. Please try again.",
  "Search bookings (guest, listing, booking ID, dates, etc.)":
    "Search bookings (guest, listing, booking ID, dates, etc.)",
  "Search bookings (public ID, guest, listing, platform refs, dates, etc.)":
    "Search bookings (public ID, guest, listing, platform refs, dates, etc.)",
  "No bookings found. Add your first booking to get started.":
    "No bookings found. Add your first booking to get started.",
  "No bookings match your search.": "No bookings match your search.",
  "Recent Bookings": "Recent Bookings",
  "View All Bookings": "View All Bookings",
  "Enter listing name": "Enter listing name",
  "Enter booking ID": "Enter booking ID",
  "Enter guest name": "Enter guest name",
  "Enter guest tax ID (default: 000000000)":
    "Enter guest tax ID (default: 000000000)",
  "Select check-in date": "Select check-in date",
  "Select check-out date": "Select check-out date",
  "Enter number of nights": "Enter number of nights",
  "Enter number of guests": "Enter number of guests",
  "Enter total amount": "Enter total amount",
  "Enter environment tax amount": "Enter environment tax amount",
  "Enter guest service fee": "Enter guest service fee",
  "Enter host service fee": "Enter host service fee",
  "Enter gross revenue": "Enter gross revenue",
  "Enter host earnings": "Enter host earnings",

  // Inventory Management
  // removed duplicate: "Inventory Management"
  "Manage your product inventory and stock levels":
    "Manage your product inventory and stock levels",
  "Complete inventory control and stock management":
    "Complete inventory control and stock management",
  "Product Catalog": "Product Catalog",
  "Manage your entire product catalog in one place":
    "Manage your entire product catalog in one place",
  "Add and edit products": "Add and edit products",
  "Product categories and tags": "Product categories and tags",
  "Barcode and SKU management": "Barcode and SKU management",
  "Product images and descriptions": "Product images and descriptions",
  "Stock Tracking": "Stock Tracking",
  "Real-time inventory tracking and alerts":
    "Real-time inventory tracking and alerts",
  "Current stock levels": "Current stock levels",
  "Low stock alerts": "Low stock alerts",
  "Stock movement history": "Stock movement history",
  "Reorder point notifications": "Reorder point notifications",
  "Purchase Orders": "Purchase Orders",
  "Streamline your ordering process": "Streamline your ordering process",
  "Create and manage purchase orders": "Create and manage purchase orders",
  "Supplier tracking": "Supplier tracking",
  "Order status updates": "Order status updates",
  "Receiving and inspection": "Receiving and inspection",
  "Inventory Reports": "Inventory Reports",
  "Detailed insights into your inventory":
    "Detailed insights into your inventory",
  "Stock valuation reports": "Stock valuation reports",
  "Turnover analysis": "Turnover analysis",
  "Dead stock identification": "Dead stock identification",
  "Export to Excel/PDF": "Export to Excel/PDF",

  // Customer Management
  "Customer Management": "Customer Management",
  "Customer Service": "Customer Service",
  Customers: "Customers",
  "Track and manage customer information":
    "Track and manage customer information",
  "Working Personnel": "Working Personnel",
  "Manage workforce records, official titles and compliance":
    "Manage workforce records, official titles and compliance",
  "Manage active personnel and workforce compliance":
    "Manage active personnel and workforce compliance",
  "Personnel directory, official ESCO titles, employment details, and compliance-ready records.":
    "Personnel directory, official ESCO titles, employment details, and compliance-ready records.",
  "Create your organization first to start managing personnel records.":
    "Create your organization first to start managing personnel records.",
  Personnel: "Personnel",
  "Add Personnel": "Add Personnel",
  "Edit Personnel": "Edit Personnel",
  "Delete Personnel": "Delete Personnel",
  "Total Personnel": "Total Personnel",
  "Active Personnel": "Active Personnel",
  "On Leave": "On Leave",
  Departments: "Departments",
  "Ending Soon": "Ending Soon",
  Directory: "Directory",
  Compliance: "Compliance",
  "Personnel Directory": "Personnel Directory",
  "Personnel Compliance": "Personnel Compliance",
  "Record Completeness": "Record Completeness",
  "No personnel yet": "No personnel yet",
  "Add your first personnel record with an official ESCO title.":
    "Add your first personnel record with an official ESCO title.",
  "No personnel found": "No personnel found",
  "Adjust your search or filters.": "Adjust your search or filters.",
  "Search personnel": "Search personnel",
  "All Employment": "All Employment",
  "Official job title library": "Official job title library",
  "Search ESCO official occupations and start a personnel record with the selected title.":
    "Search ESCO official occupations and start a personnel record with the selected title.",
  "Collapse job title library": "Collapse job title library",
  "Expand job title library": "Expand job title library",
  "Search by title, ESCO code or ISCO group":
    "Search by title, ESCO code or ISCO group",
  "No job titles match your search yet.":
    "No job titles match your search yet.",
  "job titles": "job titles",
  "official occupations": "official occupations",
  "ISCO group": "ISCO group",
  "ISCO major group": "ISCO major group",
  "ESCO code": "ESCO code",
  "No Tax ID": "No Tax ID",
  "Armed forces occupations": "Armed forces occupations",
  Managers: "Managers",
  Professionals: "Professionals",
  "Technicians and associate professionals":
    "Technicians and associate professionals",
  "Clerical support workers": "Clerical support workers",
  "Service and sales workers": "Service and sales workers",
  "Skilled agricultural, forestry and fishery workers":
    "Skilled agricultural, forestry and fishery workers",
  "Craft and related trades workers": "Craft and related trades workers",
  "Plant and machine operators and assemblers":
    "Plant and machine operators and assemblers",
  "Elementary occupations": "Elementary occupations",
  "Official Title": "Official Title",
  "Select official ESCO title": "Select official ESCO title",
  "Search ESCO title, code, or ISCO group":
    "Search ESCO title, code, or ISCO group",
  "No official title found": "No official title found",
  "Clear title": "Clear title",
  "Preferred Name": "Preferred Name",
  Employment: "Employment",
  "Employment Type": "Employment Type",
  "Personnel Status": "Personnel Status",
  Department: "Department",
  "Work Location": "Work Location",
  "Start Date": "Start Date",
  "End Date": "End Date",
  "Weekly Hours": "Weekly Hours",
  "Pay Type": "Pay Type",
  "Salary Amount": "Salary Amount",
  "Hourly Rate": "Hourly Rate",
  "Social Insurance Number": "Social Insurance Number",
  "Emergency Contact": "Emergency Contact",
  "Emergency Phone": "Emergency Phone",
  Dates: "Dates",
  Ends: "Ends",
  "Not Set": "Not Set",
  "No location": "No location",
  "No contact": "No contact",
  "Missing Tax ID": "Missing Tax ID",
  "Missing Social Insurance": "Missing Social Insurance",
  "Missing Emergency Contact": "Missing Emergency Contact",
  "Personnel record updated successfully":
    "Personnel record updated successfully",
  "Personnel record added successfully": "Personnel record added successfully",
  "Failed to update personnel record": "Failed to update personnel record",
  "Failed to add personnel record": "Failed to add personnel record",
  "Personnel removed": "Personnel removed",
  "The personnel record has been removed.":
    "The personnel record has been removed.",
  "Couldn't delete record": "Couldn't delete record",
  "Failed to delete personnel record": "Failed to delete personnel record",
  "Are you sure you want to delete this personnel record?":
    "Are you sure you want to delete this personnel record?",
  full_time: "Full-time",
  part_time: "Part-time",
  seasonal: "Seasonal",
  contractor: "Contractor",
  temporary: "Temporary",
  intern: "Intern",
  active: "Active",
  on_leave: "On leave",
  offboarded: "Offboarded",
  salary: "Salary",
  hourly: "Hourly",
  contract: "Contract",
  "Build and maintain strong customer relationships":
    "Build and maintain strong customer relationships",
  "Customer Database": "Customer Database",
  "Centralized customer information management":
    "Centralized customer information management",
  "Customer profiles with contact details":
    "Customer profiles with contact details",
  "Purchase history tracking": "Purchase history tracking",
  "Customer segmentation": "Customer segmentation",
  "Notes and preferences": "Notes and preferences",
  "Loyalty Programs": "Loyalty Programs",
  "Reward your loyal customers": "Reward your loyal customers",
  "Points-based rewards system": "Points-based rewards system",
  "Membership tiers": "Membership tiers",
  "Special discounts and offers": "Special discounts and offers",
  "Birthday and anniversary rewards": "Birthday and anniversary rewards",
  "Communication Tools": "Communication Tools",
  "Stay connected with your customers": "Stay connected with your customers",
  "Email campaigns": "Email campaigns",
  "SMS notifications": "SMS notifications",
  "Automated reminders": "Automated reminders",
  "Newsletter subscriptions": "Newsletter subscriptions",
  "Customer Analytics": "Customer Analytics",
  "Understand your customer behavior": "Understand your customer behavior",
  "Customer lifetime value": "Customer lifetime value",
  "Purchase patterns analysis": "Purchase patterns analysis",
  "Retention rate tracking": "Retention rate tracking",
  "Churn prediction": "Churn prediction",

  // Customer Management - New Fields
  "Add Customer": "Add Customer",
  "Edit Customer": "Edit Customer",
  "Delete Customer": "Delete Customer",
  "Customer Details": "Customer Details",
  "All Customers": "All Customers",
  "Total Customers": "Total Customers",
  "New This Month": "New This Month",
  "VIP Customers": "VIP Customers",
  "Avg Purchase Value": "Avg Purchase Value",
  "Customer Type": "Customer Type",
  Individual: "Individual",
  Business: "Business",
  "Full Name": "Full Name",
  "Company Name": "Company Name",
  "Tax ID (ΑΦΜ)": "Tax ID (ΑΦΜ)",
  "Tax Office (Δ.Ο.Υ.)": "Tax Office (Δ.Ο.Υ.)",
  "Customer Since": "Customer Since",
  "Last Purchase": "Last Purchase",
  "Total Purchases": "Total Purchases",
  "Total Visits": "Total Visits",
  "Average Purchase": "Average Purchase",
  "Customer Segment": "Customer Segment",
  "Customers with fewer than {{visits}} visits and total purchases up to {{amount}}.":
    "Customers with fewer than {{visits}} visits and total purchases up to {{amount}}.",
  "Customers with at least {{visits}} visits while total purchases stay at or below {{amount}}.":
    "Customers with at least {{visits}} visits while total purchases stay at or below {{amount}}.",
  "Customers with more than {{amount}} in total purchases.":
    "Customers with more than {{amount}} in total purchases.",
  "Shown for customers already marked inactive. This label is not assigned by the current automatic sales rules.":
    "Shown for customers already marked inactive. This label is not assigned by the current automatic sales rules.",
  Type: "Type",
  Contact: "Contact",
  Segment: "Segment",
  "Postal Code": "Postal Code",
  City: "City",
  Address: "Address",
  New: "New",
  Regular: "Regular",
  VIP: "VIP",
  Inactive: "Inactive",
  "Marketing Consent": "Marketing Consent",
  "Preferred Contact Method": "Preferred Contact Method",
  SMS: "SMS",
  "Basic Info": "Basic Info",
  "Contact Details": "Contact Details",
  Preferences: "Preferences",
  "Customer name is required": "Customer name is required",
  "Customer added successfully": "Customer added successfully",
  "Customer updated successfully": "Customer updated successfully",
  "Customer deleted successfully": "Customer deleted successfully",
  "Failed to add customer": "Failed to add customer",
  "Failed to update customer": "Failed to update customer",
  "Failed to delete customer": "Failed to delete customer",
  "Failed to load customers. Please try again.":
    "Failed to load customers. Please try again.",
  "Loading customers...": "Loading customers...",
  "Search customers (name, email, phone, tax ID)...":
    "Search customers (name, email, phone, tax ID)...",
  "Search customers (public ID, name, email, phone, tax ID)...":
    "Search customers (public ID, name, email, phone, tax ID)...",
  "All Segments": "All Segments",
  "All Types": "All Types",
  "All Ratings": "All Ratings",
  Stars: "Stars",
  "No Rating": "No Rating",
  "No customers found matching your filters":
    "No customers found matching your filters",
  "No customers yet. Add your first customer to get started.":
    "No customers yet. Add your first customer to get started.",
  "Update customer information": "Update customer information",
  "Add a new customer to your database": "Add a new customer to your database",
  "Enter customer name": "Enter customer name",
  "Enter company name": "Enter company name",
  "Enter tax ID": "Enter tax ID",
  "Enter tax office": "Enter tax office",
  "Enter email address": "Enter email address",
  "Enter phone number": "Enter phone number",
  "Enter street address": "Enter street address",
  "Enter city": "Enter city",
  "Enter postal code": "Enter postal code",
  "Enter country": "Enter country",
  "Enter any additional notes about this customer":
    "Enter any additional notes about this customer",
  "Saving...": "Saving...",
  "Dismiss all": "Dismiss all",
  "Update Customer": "Update Customer",
  "Update Vehicle": "Update Vehicle",
  "Update Appointment": "Update Appointment",
  "Update Rental": "Update Rental",
  "Update Repair Order": "Update Repair Order",
  "Update Listing": "Update Listing",
  "Update Event": "Update Event",
  "Update Bill": "Update Bill",
  "Update Category": "Update Category",
  "Update Personnel": "Update Personnel",
  "Update Purchase Order": "Update Purchase Order",
  "Update Sale": "Update Sale",
  "Update Register Closure": "Update Register Closure",
  "Add Register Closure": "Add Register Closure",
  "Add Catalog Item": "Add Catalog Item",
  "Update Catalog Item": "Update Catalog Item",
  "Edit customer": "Edit customer",
  "Delete customer": "Delete customer",
  customer: "customer",
  customers: "customers",
  Showing: "Showing",
  of: "of",
  "Purchase History": "Purchase History",
  "No purchase history found for this customer":
    "No purchase history found for this customer",
  "Sales will appear here once linked to this customer":
    "Sales will appear here once linked to this customer",
  "Total purchase value": "Total purchase value",
  purchase: "purchase",
  purchases: "purchases",
  Customer: "Customer",
  Optional: "Optional",
  "Select customer or leave blank": "Select customer or leave blank",
  "No customer (anonymous sale)": "No customer (anonymous sale)",
  Anonymous: "Anonymous",
  "Not recorded": "Not recorded",
  "Customer geography": "Customer geography",
  "Unknown market": "Unknown market",
  "Location pending": "Location pending",
  "Open workspace": "Open workspace",
  "Independent account": "Independent account",
  "No contact details yet": "No contact details yet",
  Visits: "Visits",
  "Customer since": "Customer since",
  "Loading customer workspace...": "Loading customer workspace...",
  "No customer found": "No customer found",
  "This customer record could not be located.":
    "This customer record could not be located.",
  "Back to customers": "Back to customers",
  "Sales rhythm": "Sales rhythm",
  "A customer-level view of monthly sales performance.":
    "A customer-level view of monthly sales performance.",
  "No recorded sales yet": "No recorded sales yet",
  "Sales linked to this customer will start building the chart automatically.":
    "Sales linked to this customer will start building the chart automatically.",
  "Recent activity": "Recent activity",
  "The most recent customer-linked transactions.":
    "The most recent customer-linked transactions.",
  "Waiting for first sale": "Waiting for first sale",
  "Once a sale is linked to this customer, activity will appear here.":
    "Once a sale is linked to this customer, activity will appear here.",
  "Business details": "Business details",
  "Commercial identity and tax profile.":
    "Commercial identity and tax profile.",
  "Working channels for the team.": "Working channels for the team.",
  "Context that helps the next teammate continue the conversation.":
    "Context that helps the next teammate continue the conversation.",
  "No internal notes yet": "No internal notes yet",
  "Add preferences, reminders or context from the next customer interaction.":
    "Add preferences, reminders or context from the next customer interaction.",
  "Add email, phone or location to make this customer easier to work with.":
    "Add email, phone or location to make this customer easier to work with.",
  Granted: "Granted",
  "Not granted": "Not granted",
  "Sort by": "Sort by",
  "Sort direction": "Sort direction",
  Ascending: "Ascending",
  Descending: "Descending",
  Hide: "Hide",
  Page: "Page",
  selected: "selected",
  "First page": "First page",
  "Previous page": "Previous page",
  "Next page": "Next page",
  "Last page": "Last page",
  "Show as cards": "Show as cards",
  "Show as table": "Show as table",
  History: "History",
  "Contact details": "Contact details",
  "Address details": "Address details",
  "Address line 2": "Address line 2",
  "Apartment, suite, unit, building": "Apartment, suite, unit, building",
  "Edit address": "Edit address",
  "Clear address": "Clear address",
  "No address found": "No address found",
  "Start typing an address": "Start typing an address",
  "Select a valid address from the list":
    "Select a valid address from the list",
  "Address autocomplete is unavailable right now":
    "Address autocomplete is unavailable right now",
  "Couldn't load the selected address": "Couldn't load the selected address",
  "Customer sales": "Customer sales",
  "Country preview unavailable": "Country preview unavailable",
  "Add a customer country to show the geographic view.":
    "Add a customer country to show the geographic view.",
  "We couldn't match this country to a supported outline yet.":
    "We couldn't match this country to a supported outline yet.",

  // Supplier detail + views
  "Loading supplier workspace...": "Loading supplier workspace...",
  "No supplier found": "No supplier found",
  "This supplier record could not be located.":
    "This supplier record could not be located.",
  "Back to suppliers": "Back to suppliers",
  "Purchase volume": "Purchase volume",
  "Total order value per date for this supplier":
    "Total order value per date for this supplier",
  "Orders you send to this supplier will start building the chart automatically.":
    "Orders you send to this supplier will start building the chart automatically.",
  "Create your organization first to start building supplier records and procurement history.":
    "Create your organization first to start building supplier records and procurement history.",
  "Last Order": "Last Order",
  "Linked Items": "Linked Items",
  "Open Orders": "Open Orders",
  "Open in orders": "Open in orders",
  lifetime: "lifetime",
  Unrated: "Unrated",

  // Advanced Reports
  "Advanced Reports": "Advanced Reports",
  "Sales Reports": "Sales Reports",
  "Sales Service": "Sales Service",
  Sales: "Sales",
  "Revenue and customer transactions": "Revenue and customer transactions",
  "Monitor revenue, transaction volume, and customer purchase history in one place.":
    "Monitor revenue, transaction volume, and customer purchase history in one place.",
  "Create your organization first to unlock sales activity tracking and customer transaction history.":
    "Create your organization first to unlock sales activity tracking and customer transaction history.",
  "Track and analyze customer sales transactions":
    "Track and analyze customer sales transactions",
  "Sales Transactions": "Sales Transactions",
  "Customer Purchase Summary": "Customer Purchase Summary",
  "Filter Transactions": "Filter Transactions",
  "Filter Customers": "Filter Customers",
  "Search customers...": "Search customers...",
  "No customers match your filters": "No customers match your filters",
  "Customers with Sales": "Customers with Sales",
  "Active customers with purchases": "Active customers with purchases",
  "From customer sales": "From customer sales",
  "Total Transactions": "Total Transactions",
  "Customer purchases": "Customer purchases",
  "Record Sale": "Record Sale",
  "Search sales...": "Search sales...",
  "All customers": "All customers",
  Company: "Company",
  Payment: "Payment",
  Notes: "Notes",
  "N/A": "N/A",
  "Customer Name": "Customer Name",
  Purchases: "Purchases",
  "Total Spent": "Total Spent",
  "Avg. Purchase": "Avg. Purchase",
  "No sales match your filters": "No sales match your filters",
  "No customer sales recorded yet": "No customer sales recorded yet",
  "No customer data available": "No customer data available",
  "Are you sure you want to delete this sale for":
    "Are you sure you want to delete this sale for",
  "The customer sale has been removed successfully.":
    "The customer sale has been removed successfully.",
  "Customer sale has been saved successfully.":
    "Customer sale has been saved successfully.",
  "Edit Customer Sale": "Edit Customer Sale",
  "Record Customer Sale": "Record Customer Sale",
  "Update the customer sale information":
    "Update the customer sale information",
  "Record a new sale for a customer": "Record a new sale for a customer",
  "Select customer": "Select customer",
  "Pick a date": "Pick a date",
  "Purchase cost": "Purchase cost",
  "No purchase cost recorded": "No purchase cost recorded",
  View: "View",
  "Converted to sale": "Converted to sale",
  "No items on this quote.": "No items on this quote.",
  "View quote": "View quote",
  "Quote actions": "Quote actions",
  "Order actions": "Order actions",
  "Manage payment": "Manage payment",
  "From orders": "From orders",
  Apply: "Apply",
  Sort: "Sort",
  "Payment history": "Payment history",
  "Status history": "Status history",
  Created: "Created",
  "Full price": "Full price",
  "Nothing has been paid yet.": "Nothing has been paid yet.",
  "Record the amount paid so far.": "Record the amount paid so far.",
  "The expense is fully paid.": "The expense is fully paid.",
  "Record the amount paid so far on this expense.":
    "Record the amount paid so far on this expense.",
  "Record the expense as fully paid.": "Record the expense as fully paid.",
  "Payment status is set with “Manage payment” on the expense row.":
    "Payment status is set with “Manage payment” on the expense row.",
  "Payment is managed on the Expenses tab.":
    "Payment is managed on the Expenses tab.",
  "Payment for this order is handled on the Expenses tab.":
    "Payment for this order is handled on the Expenses tab.",
  "Payment is managed under “Manage payment”.":
    "Payment is managed under “Manage payment”.",
  "Payment status is managed on the Expenses tab.":
    "Payment status is managed on the Expenses tab.",
  "No supplier": "No supplier",
  "Record the amount paid so far on this order.":
    "Record the amount paid so far on this order.",
  "Receive items": "Receive items",
  "Approve this order so it can advance and receive stock.":
    "Approve this order so it can advance and receive stock.",
  "This order is already approved.": "This order is already approved.",
  "This order doesn't require approval.":
    "This order doesn't require approval.",
  "Record received quantities and add the stock.":
    "Record received quantities and add the stock.",
  "Available once the order is approved or placed.":
    "Available once the order is approved or placed.",
  "Mark as pending": "Mark as pending",
  "Move the order into the pending queue.":
    "Move the order into the pending queue.",
  "Mark as approved": "Mark as approved",
  "Approve the order so it can be placed and received.":
    "Approve the order so it can be placed and received.",
  "Mark as ordered": "Mark as ordered",
  "Record that the order was placed with the supplier.":
    "Record that the order was placed with the supplier.",
  "Close order": "Close order",
  "Close a fully received order.": "Close a fully received order.",
  "Return to draft": "Return to draft",
  "Send the order back to draft for edits.":
    "Send the order back to draft for edits.",
  "Not available for a {{status}} order.":
    "Not available for a {{status}} order.",
  "Mark as unpaid": "Mark as unpaid",
  "Record that nothing has been paid yet.":
    "Record that nothing has been paid yet.",
  "Mark as partially paid": "Mark as partially paid",
  "Record that part of the order has been paid.":
    "Record that part of the order has been paid.",
  "Mark as paid": "Mark as paid",
  "Record the order as fully paid.": "Record the order as fully paid.",
  "This is the current payment status.": "This is the current payment status.",
  "Unknown supplier": "Unknown supplier",
  "Order date": "Order date",
  "Expected date": "Expected date",
  "No items on this order.": "No items on this order.",
  "View order": "View order",
  Lifecycle: "Lifecycle",
  Sharing: "Sharing",
  "Copy public page link": "Copy public page link",
  "Record that you sent this quote to the customer.":
    "Record that you sent this quote to the customer.",
  "Accept the quote and create a sale from its lines.":
    "Accept the quote and create a sale from its lines.",
  "Record that the customer declined this quote.":
    "Record that the customer declined this quote.",
  "Copy a link the customer can open to accept or decline online.":
    "Copy a link the customer can open to accept or decline online.",
  "This quote has already been sent.": "This quote has already been sent.",
  "This quote was converted to a sale.": "This quote was converted to a sale.",
  "This quote was declined.": "This quote was declined.",
  "Already converted to a sale.": "Already converted to a sale.",
  "This quote was accepted.": "This quote was accepted.",
  "This quote is already declined.": "This quote is already declined.",
  "The quote is marked as sent and ready to share.":
    "The quote is marked as sent and ready to share.",
  "The quote is recorded as declined.": "The quote is recorded as declined.",
  "The quote and its lines were removed.":
    "The quote and its lines were removed.",
  "Your changes were saved.": "Your changes were saved.",
  "The quote is ready to send.": "The quote is ready to send.",
  "B.R.O. Agent": "B.R.O. Agent",
  "Pick date & time": "Pick date & time",
  Hour: "Hour",
  Minute: "Minute",
  "Payment Method": "Payment Method",
  Card: "Card",
  "Bank Transfer": "Bank Transfer",
  "Optional notes": "Optional notes",
  "Average Transaction": "Average Transaction",
  "Per transaction": "Per transaction",
  "All Payment Methods": "All Payment Methods",
  sales: "sales",
  "All Sales": "All Sales",
  // Products & Services Catalog
  "Products & Services": "Products & Services",
  "Browse the official AADE templates and curate your own catalog for quick POS entry.":
    "Browse the official AADE templates and curate your own catalog for quick POS entry.",
  "Template library": "Template library",
  "Search Greek government templates and add them to your catalog.":
    "Search Greek government templates and add them to your catalog.",
  "Collapse template library": "Collapse template library",
  "Expand template library": "Expand template library",
  "Provide the required tax category details to add this item manually.":
    "Provide the required tax category details to add this item manually.",
  "Manual template details": "Manual template details",
  "Provide the AADE category information for this manual entry.":
    "Provide the AADE category information for this manual entry.",
  "Category code (ΚΑΔ)": "Category code (ΚΑΔ)",
  "e.g. 5610": "e.g. 5610",
  "Category label": "Category label",
  "Short description of the activity": "Short description of the activity",
  "Template name (official)": "Template name (official)",
  "Official template name": "Official template name",
  "Item type": "Item type",
  "Select item type": "Select item type",
  Product: "Product",
  Service: "Service",
  Bundle: "Bundle",
  Pieces: "Pieces",
  Kilograms: "Kilograms",
  Grams: "Grams",
  Liters: "Liters",
  Milliliters: "Milliliters",
  Meters: "Meters",
  Centimeters: "Centimeters",
  Box: "Box",
  Pack: "Pack",
  Set: "Set",
  Hours: "Hours",
  Days: "Days",
  Sessions: "Sessions",
  Guests: "Guests",
  product: "Product",
  service: "Service",
  bundle: "Bundle",
  "Template description (optional)": "Template description (optional)",
  "This appears in bookkeeping exports only.":
    "This appears in bookkeeping exports only.",
  "Please provide category code, category label, and template name.":
    "Please provide category code, category label, and template name.",
  "Add manual item": "Add manual item",
  "Search by name, category or code": "Search by name, category or code",
  "Filter by type": "Filter by type",
  "Filter by sector": "Filter by sector",
  "All types": "All types",
  "All sectors": "All sectors",
  Products: "Products",
  Bundles: "Bundles",
  Category: "Category",
  Template: "Template",
  Unit: "Unit",
  VAT: "VAT",
  αφορολόγητο: "αφορολόγητο",
  Action: "Action",
  "Catalog active badge": "ACTIVE",
  "Catalog inactive badge": "INACTIVE",
  Add: "Add",
  Price: "Price",
  "Unable to load templates": "Unable to load templates",
  "Please try again in a few moments.": "Please try again in a few moments.",
  "Unable to load catalog": "Unable to load catalog",
  "Refresh the page or try again shortly.":
    "Refresh the page or try again shortly.",
  "Select a template first.": "Select a template first.",
  "Catalog item added": "Catalog item added",
  "The template is now available in your catalog.":
    "The template is now available in your catalog.",
  "Catalog item deleted": "Catalog item deleted",
  "Unable to save catalog item": "Unable to save catalog item",
  "Check your input and try again.": "Check your input and try again.",
  "Select a catalog entry first.": "Select a catalog entry first.",
  "Catalog item updated": "Catalog item updated",
  "Changes saved successfully.": "Changes saved successfully.",
  "Unable to update item": "Unable to update item",
  "Please try again.": "Please try again.",
  "Something went wrong. Please try again.":
    "Something went wrong. Please try again.",
  "Report name is required": "Report name is required",
  "Item reactivated": "Item reactivated",
  "The entry is available for new sales.":
    "The entry is available for new sales.",
  "Item deactivated": "Item deactivated",
  "Existing sales keep their link, but new ones cannot use it.":
    "Existing sales keep their link, but new ones cannot use it.",
  "Unable to change status": "Unable to change status",
  "Unable to delete catalog item": "Unable to delete catalog item",
  "You cannot delete this item because recorded sales still reference it.":
    "You cannot delete this item because recorded sales still reference it.",
  "No templates match your search yet.": "No templates match your search yet.",
  "Showing up to {{count}} templates": "Showing up to {{count}} templates",
  "Store catalog": "Store catalog",
  "Manage the products and services your team can select during sales.":
    "Manage the products and services your team can select during sales.",
  "Potential Sales": "Potential Sales",
  "Potential Sale Items": "Potential Sale Items",
  "Available Potential Sales": "Available Potential Sales",
  "Active Catalog Items": "Active Catalog Items",
  "Enable the catalog items that should be suggested during appointment workflows.":
    "Enable the catalog items that should be suggested during appointment workflows.",
  "Search potential sales": "Search potential sales",
  "Showing {{current}} of {{total}} potential sale items":
    "Showing {{current}} of {{total}} potential sale items",
  "No potential sale items yet": "No potential sale items yet",
  "Add catalog items in Products & Services, then choose which ones should be suggested for appointments.":
    "Add catalog items in Products & Services, then choose which ones should be suggested for appointments.",
  "No potential sale items match your search":
    "No potential sale items match your search",
  "Potential sale enabled": "Potential sale enabled",
  "This item can be suggested during appointments.":
    "This item can be suggested during appointments.",
  "Potential sale disabled": "Potential sale disabled",
  "This item will not be suggested during appointments.":
    "This item will not be suggested during appointments.",
  "Unable to update potential sale": "Unable to update potential sale",
  "Show as potential sale": "Show as potential sale",
  "Hide as potential sale": "Hide as potential sale",
  "Suggested in appointments": "Suggested in appointments",
  "Not suggested": "Not suggested",
  "Your catalog is empty. Add a template to get started.":
    "Your catalog is empty. Add a template to get started.",
  "No catalog entries match your filters.":
    "No catalog entries match your filters.",
  "Search catalog (name, code, category)...":
    "Search catalog (name, code, category)...",
  "All statuses": "All statuses",
  "Only active": "Only active",
  "Only inactive": "Only inactive",
  Next: "Next",
  Previous: "Previous",
  "Rows per page": "Rows per page",
  "Showing {{start}}-{{end}} of {{total}} entries":
    "Showing {{start}}-{{end}} of {{total}} entries",
  "Showing {{current}} of {{total}} catalog entries":
    "Showing {{current}} of {{total}} catalog entries",
  "The entry has been removed from your catalog.":
    "The entry has been removed from your catalog.",
  "Delete catalog item": "Delete catalog item",
  "This permanently removes the entry from your store catalog. This action cannot be undone.":
    "This permanently removes the entry from your store catalog. This action cannot be undone.",
  "Delete item": "Delete item",

  // Catalog Item Dialog
  "Add to catalog": "Add to catalog",
  "Edit catalog item": "Edit catalog item",
  "Customize the template before adding it to your catalog.":
    "Customize the template before adding it to your catalog.",
  "Update the catalog entry details below.":
    "Update the catalog entry details below.",
  "A name is required.": "A name is required.",
  "Please provide a valid default price.":
    "Please provide a valid default price.",
  "Please provide a valid VAT rate.": "Please provide a valid VAT rate.",
  "Failed to save catalog item.": "Failed to save catalog item.",
  "Display name": "Display name",
  "How this item appears in your catalog":
    "How this item appears in your catalog",
  "Managed from Inventory": "Managed from Inventory",
  "Managed from inventory": "Managed from inventory",
  "This catalog item is managed from Inventory.":
    "This catalog item is managed from Inventory.",
  "Edit name, price, unit, and active state from the linked inventory item instead.":
    "Edit name, price, unit, and active state from the linked inventory item instead.",
  "Made in house": "Made in house",
  "Enable this if sales should consume inventory components instead of finished stock.":
    "Enable this if sales should consume inventory components instead of finished stock.",
  "After saving, use the Components tab to link the inventory items this product consumes.":
    "After saving, use the Components tab to link the inventory items this product consumes.",
  "Optional code": "Optional code",
  "Internal SKU or reference": "Internal SKU or reference",
  "Default price": "Default price",
  "Default price (€)": "Default price (€)",
  "VAT (%)": "VAT (%)",
  "Select VAT rate": "Select VAT rate",
  "Select unit": "Select unit",
  "Unit label": "Unit label",
  "Notes / description": "Notes / description",
  "Optional notes that appear when selecting the item":
    "Optional notes that appear when selecting the item",
  "Bundle items": "Bundle items",
  "bundle items": "bundle items",
  components: "components",
  "Catalog item sections": "Catalog item sections",
  "Save this catalog item first, then return here to link the inventory components it consumes.":
    "Save this catalog item first, then return here to link the inventory components it consumes.",
  "Save to catalog": "Save to catalog",

  // Customer Sale Dialog line items
  "Attach catalog items to keep totals and reporting in sync.":
    "Attach catalog items to keep totals and reporting in sync.",
  "Optional notes visible in reports": "Optional notes visible in reports",
  "Line items": "Line items",
  "Order items": "Order items",
  "Sale items": "Sale items",
  "Show details": "Show details",
  "Hide details": "Hide details",
  "Choose products or services from your catalog. Totals update automatically.":
    "Choose products or services from your catalog. Totals update automatically.",
  "Add item": "Add item",
  "No catalog entries yet. Create them under Products & Services before recording sales.":
    "No catalog entries yet. Create them under Products & Services before recording sales.",
  "Line {{index}}": "Line {{index}}",
  "Catalog item": "Catalog item",
  "Select item": "Select item",
  "Unit price (€)": "Unit price (€)",
  "Discount (€)": "Discount (€)",
  "Item notes": "Item notes",
  "Optional line item note": "Optional line item note",
  "Line total": "Line total",
  "Sale total for {{customer}}": "Sale total for {{customer}}",
  "Add at least one product or service": "Add at least one product or service",
  "Select a catalog item for line {{index}}":
    "Select a catalog item for line {{index}}",
  "Quantity must be greater than zero (line {{index}})":
    "Quantity must be greater than zero (line {{index}})",
  "Unit price must be valid (line {{index}})":
    "Unit price must be valid (line {{index}})",
  "Discount must be zero or positive (line {{index}})":
    "Discount must be zero or positive (line {{index}})",
  "Invalid line item data": "Invalid line item data",
  "Catalog item #{{id}}": "Catalog item #{{id}}",
  "+{{count}} more": "+{{count}} more",
  "No items": "No items",
  "Generate detailed business reports": "Generate detailed business reports",
  "Comprehensive business intelligence and reporting":
    "Comprehensive business intelligence and reporting",
  "Financial Reports": "Financial Reports",
  "Complete financial overview and analysis":
    "Complete financial overview and analysis",
  "Profit and loss statements": "Profit and loss statements",
  "Cash flow analysis": "Cash flow analysis",
  "Balance sheets": "Balance sheets",
  "Tax reports": "Tax reports",
  "Sales Analytics": "Sales Analytics",
  "Deep insights into your sales performance":
    "Deep insights into your sales performance",
  "Sales by product/category": "Sales by product/category",
  "Time-based analysis": "Time-based analysis",
  "Sales forecasting": "Sales forecasting",
  "Performance metrics": "Performance metrics",
  "Detailed stock and inventory analysis":
    "Detailed stock and inventory analysis",
  "Stock valuation": "Stock valuation",
  "Product movement tracking": "Product movement tracking",
  "ABC analysis": "ABC analysis",
  "Aging reports": "Aging reports",
  "Custom Reports": "Custom Reports",
  "Build reports tailored to your needs":
    "Build reports tailored to your needs",
  "Drag-and-drop report builder": "Drag-and-drop report builder",
  "Scheduled report generation": "Scheduled report generation",
  "Multiple export formats": "Multiple export formats",
  "Email delivery automation": "Email delivery automation",

  // Coming Soon Features
  "Shipping Management": "Shipping Management",
  Appointments: "Appointments",
  "Payment Processing": "Payment Processing",

  // Platform Integrations
  "Platform Integrations": "Platform Integrations",
  "Manage Airbnb and Booking.com connections":
    "Manage Airbnb and Booking.com connections",
  "Manage Platform Integrations": "Manage Platform Integrations",
  "Sync bookings automatically from Airbnb and Booking.com":
    "Sync bookings automatically from Airbnb and Booking.com",
  "Sync All": "Sync All",
  "Add Platform": "Add Platform",
  "Platform Credentials": "Platform Credentials",
  "Manage your platform API credentials and sync settings":
    "Manage your platform API credentials and sync settings",
  "No platforms connected": "No platforms connected",
  "Get started by adding your first platform integration":
    "Get started by adding your first platform integration",
  "Property/Hotel ID": "Property/Hotel ID",
  "Sync Status": "Sync Status",
  "Last Sync": "Last Sync",
  "Sync History": "Sync History",
  "Recent synchronization activity": "Recent synchronization activity",
  "No sync history available": "No sync history available",
  "Bookings Synced": "Bookings Synced",
  "Add Platform Credential": "Add Platform Credential",
  "Edit Platform Credential": "Edit Platform Credential",
  "Configure your platform API credentials and sync preferences":
    "Configure your platform API credentials and sync preferences",
  "Credential Name": "Credential Name",
  "e.g., My Santorini Villa": "e.g., My Santorini Villa",
  "API Key": "API Key",
  "Enter Booking.com API key": "Enter Booking.com API key",
  "Leave blank to keep existing key": "Leave blank to keep existing key",
  "API Secret": "API Secret",
  "Enter API secret (if required)": "Enter API secret (if required)",
  "Hotel ID": "Hotel ID",
  "e.g., 123456": "e.g., 123456",
  "Property ID": "Property ID",
  "e.g., 12345678": "e.g., 12345678",
  "iCal URL": "iCal URL",
  "Get this from your Airbnb calendar export settings":
    "Get this from your Airbnb calendar export settings",
  "Enable automatic sync": "Enable automatic sync",
  "Sync Frequency (hours)": "Sync Frequency (hours)",
  "Every 15 minutes": "Every 15 minutes",
  "Every 30 minutes": "Every 30 minutes",
  "Every hour": "Every hour",
  "Every 2 hours": "Every 2 hours",
  "Every 3 hours": "Every 3 hours",
  "Every 6 hours": "Every 6 hours",
  "Every 12 hours": "Every 12 hours",
  "Once daily": "Once daily",
  "Once a day": "Once a day",
  "Failed to load platform credentials": "Failed to load platform credentials",
  "Credential added successfully": "Credential added successfully",
  "Credential updated successfully": "Credential updated successfully",
  "Failed to save credential": "Failed to save credential",
  "Are you sure you want to delete this credential?":
    "Are you sure you want to delete this credential?",
  "Credential deleted successfully": "Credential deleted successfully",
  "Failed to delete credential": "Failed to delete credential",
  "An unexpected error occurred. Please try again or refresh the page.":
    "An unexpected error occurred. Please try again or refresh the page.",
  "Connection Test": "Connection Test",
  "Connection successful!": "Connection successful!",
  "Connection Failed": "Connection Failed",
  "Unable to connect to platform": "Unable to connect to platform",
  "Sync Started": "Sync Started",
  "Syncing platforms...": "Syncing platforms...",
  "Sync Failed": "Sync Failed",
  "Failed to start sync": "Failed to start sync",

  // Gmail Integration
  "Gmail Integration": "Gmail Integration",
  "Connect Gmail to automatically enrich booking data":
    "Connect Gmail to automatically enrich booking data",
  "Connect Gmail": "Connect Gmail",
  "Disconnect Gmail": "Disconnect Gmail",
  "Gmail connected": "Gmail connected",
  "Gmail not connected": "Gmail not connected",
  "Last Gmail sync": "Last Gmail sync",
  "Sync Gmail Now": "Sync Gmail Now",
  "Gmail Sync Settings": "Gmail Sync Settings",
  "Sync Interval": "Sync Interval",
  "Every 5 minutes": "Every 5 minutes",
  Daily: "Daily",
  "Gmail Sync Interval": "Gmail Sync Interval",
  "How often to check for new Airbnb confirmation emails":
    "How often to check for new Airbnb confirmation emails",
  "Automatically sync Gmail": "Automatically sync Gmail",
  "Enable automatic Gmail synchronization":
    "Enable automatic Gmail synchronization",
  "Gmail sync started": "Gmail sync started",
  "Syncing Gmail...": "Syncing Gmail...",
  "Gmail sync completed": "Gmail sync completed",
  "Gmail synced successfully": "Gmail synced successfully",
  "Gmail sync failed": "Gmail sync failed",
  "Failed to sync Gmail": "Failed to sync Gmail",
  "Gmail disconnected successfully": "Gmail disconnected successfully",
  "Failed to disconnect Gmail": "Failed to disconnect Gmail",
  "Are you sure you want to disconnect Gmail?":
    "Are you sure you want to disconnect Gmail?",
  "This will stop automatic email syncing.":
    "This will stop automatic email syncing.",
  "emails processed": "emails processed",
  "bookings enriched": "bookings enriched",
  Connected: "Connected",
  "Not connected": "Not connected",
  "Gmail Status": "Gmail Status",
  "Interval updated": "Interval updated",
  "Gmail sync interval updated successfully":
    "Gmail sync interval updated successfully",
  "Failed to update interval": "Failed to update interval",
  "Enriched from email": "Enriched from email",
  "How it works": "How it works",
  "Connect your Gmail account using Google OAuth":
    "Connect your Gmail account using Google OAuth",
  "We'll scan for Airbnb confirmation emails automatically":
    "We'll scan for Airbnb confirmation emails automatically",
  "Booking details are extracted and saved to your database":
    "Booking details are extracted and saved to your database",
  "All financial data, guest info, and dates are captured":
    "All financial data, guest info, and dates are captured",
  "Enter a friendly name (e.g., Downtown Apartment)":
    "Enter a friendly name (e.g., Downtown Apartment)",
  "Hotel/Property ID": "Hotel/Property ID",
  "iCal Feed URL": "iCal Feed URL",
  "Enable Auto-Sync": "Enable Auto-Sync",
  "Loading bookings...": "Loading bookings...",
  "Test Connection": "Test Connection",
  "Test Credential": "Test Credential",
  "Edit Credential": "Edit Credential",
  "Delete Credential": "Delete Credential",
  "Go back": "Go back",
  Refresh: "Refresh",
  "Copy to clipboard": "Copy to clipboard",
  "Previous month": "Previous month",
  "Next month": "Next month",
  "Airbnb Integration": "Airbnb Integration",
  "Airbnb Gmail Integration": "Airbnb Gmail Integration",
  "Booking.com Integration": "Booking.com Integration",
  "All Bookings": "All Bookings",
  "Edit Booking.com Integration": "Edit Booking.com Integration",
  "Add Booking.com Integration": "Add Booking.com Integration",
  "Configure your Booking.com iCal feed settings":
    "Configure your Booking.com iCal feed settings",
  "Guest Information": "Guest Information",
  "Booking Details": "Booking Details",
  "Financial Details": "Financial Details",
  "Gmail Account": "Gmail Account",
  "Enter Booking.com hotel ID": "Enter Booking.com hotel ID",
  "Enter iCal feed URL for calendar sync":
    "Enter iCal feed URL for calendar sync",
  "Get this from your Booking.com extranet under Calendar sync":
    "Get this from your Booking.com extranet under Calendar sync",
  "Manage Booking.com iCal connections": "Manage Booking.com iCal connections",
  "No Booking.com integrations configured":
    "No Booking.com integrations configured",
  "Add a Booking.com iCal feed to sync your reservations":
    "Add a Booking.com iCal feed to sync your reservations",
  "Integration Name": "Integration Name",
  "Sync Enabled": "Sync Enabled",
  "Last Used": "Last Used",
  "Connect your Gmail account to automatically parse Airbnb booking confirmation emails":
    "Connect your Gmail account to automatically parse Airbnb booking confirmation emails",
  "Last sync": "Last sync",
  "Sync Now": "Sync Now",
  Disconnect: "Disconnect",
  "Accommodation Service": "Accommodation Service",
  "Manage your accommodation bookings and platform integrations":
    "Manage your accommodation bookings and platform integrations",
  "Add Booking.com": "Add Booking.com",
  "Enter environment tax": "Enter environment tax",
  "Enter cleaning fee": "Enter cleaning fee",
  "Enter service fee": "Enter service fee",
  "Enter platform fee": "Enter platform fee",
  "Enter discount": "Enter discount",
  // Privacy Policy
  "Privacy Policy": "Privacy Policy",
  "Last updated": "Last updated",
  "November 7, 2025": "November 7, 2025",
  Introduction: "Introduction",
  privacy_intro:
    "LM Korvin ('we', 'us', or 'our') operates the LM Korvin business management platform. This Privacy Policy explains how we collect, use, disclose, and safeguard your information when you use our service. We are committed to protecting your privacy and handling your data in an open and transparent manner.",
  "Information We Collect": "Information We Collect",
  privacy_account_info:
    "When you create an account, we collect your username, email address, password (encrypted), store name, and tax ID for business identification purposes.",
  "Business Data": "Business Data",
  privacy_business_data:
    "We collect and store business-related information you enter into the system, including bills, sales records, supplier information, customer data, inventory, and accommodation bookings.",
  "Gmail API Data": "Gmail API Data",
  privacy_gmail_data:
    "When you connect your Gmail account to enrich Airbnb booking data, we access:",
  privacy_gmail_point_1:
    "Email metadata (subject, sender, date) from Airbnb confirmation emails only",
  privacy_gmail_point_2:
    "Email content specifically from automated@airbnb.com and noreply@airbnb.com",
  privacy_gmail_point_3:
    "OAuth tokens to maintain secure access to your Gmail account",
  "How We Use Your Information": "How We Use Your Information",
  privacy_usage_intro: "We use the collected information for:",
  privacy_usage_1: "Providing and maintaining our service functionality",
  privacy_usage_2:
    "Processing and managing your business data (bills, sales, bookings)",
  privacy_usage_3:
    "Automatically enriching Airbnb booking records with guest information from confirmation emails",
  privacy_usage_4: "Authenticating users and securing accounts",
  privacy_usage_5:
    "Improving our service based on usage patterns and user feedback",
  "Gmail API Specific Use": "Gmail API Specific Use",
  privacy_gmail_specific:
    "Gmail API access is used exclusively for the following limited purpose:",
  privacy_gmail_use_1:
    "Reading Airbnb confirmation emails to extract booking details (guest name, confirmation code, dates, pricing)",
  privacy_gmail_use_2:
    "Matching extracted data with existing bookings in your LM Korvin account",
  privacy_gmail_use_3:
    "Enriching booking records with complete guest and payment information",
  privacy_gmail_use_4: "Marking processed emails to avoid duplicate processing",
  privacy_gmail_no_share:
    "We do NOT read, store, or process any emails other than Airbnb confirmation emails. Your Gmail data is NEVER shared with third parties, used for advertising, or transferred to other services.",
  "Data Storage and Security": "Data Storage and Security",
  privacy_security_intro:
    "We implement appropriate technical and organizational measures to protect your data:",
  privacy_security_1:
    "All passwords are encrypted using bcrypt hashing algorithm",
  privacy_security_2:
    "Gmail OAuth tokens are securely stored and encrypted in our database",
  privacy_security_3:
    "SSL/TLS encryption for all data transmission between your browser and our servers",
  privacy_security_4:
    "Access controls and authentication mechanisms to prevent unauthorized access",
  "Data Retention": "Data Retention",
  privacy_retention_intro: "We retain your data as follows:",
  privacy_retention_1:
    "Business data: Retained as long as your account is active",
  privacy_retention_2:
    "Gmail OAuth tokens: Retained until you disconnect Gmail integration",
  privacy_retention_3:
    "Processed email metadata: Retained to prevent duplicate processing and maintain sync history",
  "Your Rights (GDPR)": "Your Rights (GDPR)",
  privacy_rights_intro:
    "Under GDPR and applicable data protection laws, you have the following rights:",
  "Right to Access": "Right to Access",
  privacy_right_access:
    "You can request a copy of the personal data we hold about you",
  "Right to Rectification": "Right to Rectification",
  privacy_right_rectification:
    "You can request correction of inaccurate or incomplete data",
  "Right to Erasure": "Right to Erasure",
  privacy_right_erasure:
    "You can request deletion of your personal data (right to be forgotten)",
  "Right to Data Portability": "Right to Data Portability",
  privacy_right_portability:
    "You can request your data in a structured, machine-readable format",
  "Right to Withdraw Consent": "Right to Withdraw Consent",
  privacy_right_withdraw:
    "You can disconnect Gmail integration at any time from Platform Settings, which will revoke our access to your Gmail data",
  "Third-Party Services": "Third-Party Services",
  privacy_third_party_intro:
    "Our service integrates with the following third-party services:",
  privacy_third_party_gmail:
    "Used solely to read Airbnb confirmation emails for booking enrichment. Subject to Google's Privacy Policy and API Services User Data Policy.",
  privacy_third_party_platforms:
    "We sync booking data from these platforms via iCal feeds. We do not share your data with these platforms.",
  "Children's Privacy": "Children's Privacy",
  privacy_children:
    "Our service is not intended for individuals under 18 years of age. We do not knowingly collect personal information from children.",
  "Changes to This Privacy Policy": "Changes to This Privacy Policy",
  privacy_changes:
    "We may update this Privacy Policy from time to time. We will notify you of any changes by updating the 'Last updated' date. Continued use of the service after changes constitutes acceptance of the updated policy.",
  "Contact Us": "Contact Us",
  privacy_contact_intro:
    "If you have questions about this Privacy Policy or wish to exercise your data rights, please contact us:",
  "All rights reserved": "All rights reserved",
  "Google API Services User Data Policy":
    "Google API Services User Data Policy",
  privacy_google_api_policy:
    "LM Korvin's use of information received from Google APIs adheres to the Google API Services User Data Policy, including the Limited Use requirements.",
  "View Google API Services User Data Policy":
    "View Google API Services User Data Policy",

  // Command Palette
  Search: "Search",
  "Search for actions, pages, and more...":
    "Search for actions, pages, and more...",
  "Recent Searches": "Recent Searches",
  "No results found": "No results found",
  "Try a different search term": "Try a different search term",
  Navigate: "Navigate",
  Select: "Select",
  "Quick Actions": "Quick Actions",
  results: "results",
  "View overview and statistics": "View overview and statistics",
  "Manage accommodation bookings": "Manage accommodation bookings",
  "Track sales and revenue": "Track sales and revenue",
  "Manage expenses and bills": "Manage expenses and bills",
  "Manage suppliers and vendors": "Manage suppliers and vendors",
  "Create and track purchase orders": "Create and track purchase orders",
  "View business reports": "View business reports",
  "Configure application settings": "Configure application settings",
  "Create a new booking": "Create a new booking",
  "Record a new sale": "Record a new sale",
  "Record a new expense": "Record a new expense",
  "Add a new supplier": "Add a new supplier",
  "Add a new inventory item": "Add a new inventory item",
  "Create a new purchase order": "Create a new purchase order",

  // Inventory & Suppliers
  Inventory: "Inventory",
  "Inventory Management": "Inventory Management",
  "Suppliers & Orders": "Suppliers & Orders",
  "Manage suppliers and purchase orders":
    "Manage suppliers and purchase orders",
  "Track and manage your inventory items, stock levels, and suppliers":
    "Track and manage your inventory items, stock levels, and suppliers",
  "Manage inventory items, stock levels, and get low-stock alerts":
    "Manage inventory items, stock levels, and get low-stock alerts",
  // removed duplicate: Suppliers
  "Supplier Management": "Supplier Management",
  "Manage your suppliers and vendor relationships":
    "Manage your suppliers and vendor relationships",
  "Add Supplier": "Add Supplier",
  // removed duplicate: "Edit Supplier"
  "Supplier Details": "Supplier Details",
  "Supplier Code": "Supplier Code",
  "Supplier Name": "Supplier Name",
  Financial: "Financial",
  People: "People",
  "Update supplier information and contacts":
    "Update supplier information and contacts",
  "Add a new supplier to manage your inventory sources":
    "Add a new supplier to manage your inventory sources",
  "Add contact people for this supplier":
    "Add contact people for this supplier",
  "No contacts added yet": "No contacts added yet",
  "Click 'Add Contact' to add supplier contacts":
    "Click 'Add Contact' to add supplier contacts",
  "Loading contacts...": "Loading contacts...",
  "e.g., Sales Manager": "e.g., Sales Manager",
  "EUR - Euro": "EUR - Euro",
  "USD - US Dollar": "USD - US Dollar",
  "GBP - British Pound": "GBP - British Pound",
  Information: "Information",
  "Bank Details": "Bank Details",
  "Legal Name": "Legal Name",
  "Tax Office": "Tax Office",
  "Competent GEMI Service": "Competent GEMI Service",
  "Supplier Type": "Supplier Type",
  "Payment Terms": "Payment Terms",
  "Payment Terms (Days)": "Payment Terms (Days)",
  // removed duplicate: "Payment Method"
  "Credit Limit": "Credit Limit",
  Currency: "Currency",
  "Bank Name": "Bank Name",
  "Bank IBAN": "Bank IBAN",
  Rating: "Rating",
  Website: "Website",
  Mobile: "Mobile",
  "Supplier Contacts": "Supplier Contacts",
  "Add Contact": "Add Contact",
  "Contact Name": "Contact Name",
  "Contact Role": "Contact Role",
  "Primary Contact": "Primary Contact",
  Primary: "Primary",
  Secondary: "Secondary",
  Greece: "Greece",
  "Contact name": "Contact name",
  "Enter supplier name": "Enter supplier name",
  "Enter legal/registered name if different":
    "Enter legal/registered name if different",
  "Enter any additional notes": "Enter any additional notes",
  "Enter mobile number": "Enter mobile number",
  "Enter credit limit": "Enter credit limit",
  "Enter bank name": "Enter bank name",
  "Enter IBAN": "Enter IBAN",
  "No suppliers yet": "No suppliers yet",
  "Add your first supplier to get started":
    "Add your first supplier to get started",
  "Search suppliers...": "Search suppliers...",
  "Search suppliers (name, code, email, tax ID)...":
    "Search suppliers (name, code, email, tax ID)...",
  goods: "Goods",
  services: "Services Only",
  both: "Goods & Services",
  // Supplier Type enum values
  Manufacturer: "Manufacturer",
  Distributor: "Distributor",
  Wholesaler: "Wholesaler",
  Retailer: "Retailer",
  "Service Provider": "Service Provider",
  Other: "Other",
  // Payment Terms enum values
  Immediate: "Immediate",
  "Net 7 days": "Net 7 days",
  "Net 15 days": "Net 15 days",
  "Net 30 days": "Net 30 days",
  "Net 45 days": "Net 45 days",
  "Net 60 days": "Net 60 days",
  "Net 90 days": "Net 90 days",
  Custom: "Custom",
  bank_transfer: "Bank Transfer",
  cash: "Cash",
  check: "Check",
  credit_card: "Credit Card",
  other: "Other",
  "Supplier saved": "Supplier saved",
  // removed duplicate: "Supplier deleted"
  "Supplier deleted successfully": "Supplier deleted successfully",
  "Supplier updated successfully": "Supplier updated successfully",
  "Supplier added successfully": "Supplier added successfully",
  "Failed to delete supplier": "Failed to delete supplier",
  "Failed to update supplier": "Failed to update supplier",
  "Failed to add supplier": "Failed to add supplier",
  "Cannot delete supplier": "Cannot delete supplier",
  "Supplier has linked items or orders": "Supplier has linked items or orders",
  "A supplier with this name already exists":
    "A supplier with this name already exists",
  "A supplier with this Tax ID already exists":
    "A supplier with this Tax ID already exists",

  // Inventory Items
  "Inventory Items": "Inventory Items",
  "Add Item": "Add Item",
  "Edit Item": "Edit Item",
  "Item Details": "Item Details",
  SKU: "SKU",
  Barcode: "Barcode",
  "Item Name": "Item Name",
  Description: "Description",
  // removed duplicate: Category
  // removed duplicate: Unit
  "Cost Price": "Cost Price",
  "Selling Price": "Selling Price",
  "Wholesale Price": "Wholesale Price",
  "Current Stock": "Current Stock",
  "Recorded Stock": "Recorded Stock",
  "Stock Count": "Stock Count",
  "Count Stock": "Count Stock",
  "Counted Quantity": "Counted Quantity",
  "Reconcile Count": "Reconcile Count",
  "Reconcile physical stock with recorded inventory":
    "Reconcile physical stock with recorded inventory",
  "Counted quantity must be zero or greater":
    "Counted quantity must be zero or greater",
  "Stock count reconciled successfully": "Stock count reconciled successfully",
  "Failed to reconcile stock count": "Failed to reconcile stock count",
  "Reserved Stock": "Reserved Stock",
  "Minimum Stock": "Minimum Stock",
  "Reorder Point": "Reorder Point",
  "Reorder Quantity": "Reorder Quantity",
  "Primary Supplier": "Primary Supplier",
  Location: "Location",
  "Weight (kg)": "Weight (kg)",
  "Track Stock": "Track Stock",
  "Allow Negative Stock": "Allow Negative Stock",
  "No inventory items yet": "No inventory items yet",
  "Add your first inventory item to get started":
    "Add your first inventory item to get started",
  "Search inventory...": "Search inventory...",
  "Low Stock Items": "Low Stock Items",
  "Items below reorder point": "Items below reorder point",
  "All items are sufficiently stocked": "All items are sufficiently stocked",
  Shortage: "Shortage",
  "Item saved": "Item saved",
  "Item deleted": "Item deleted",
  "Cannot delete item": "Cannot delete item",
  "Item has linked products or orders": "Item has linked products or orders",

  // Stock Movements
  "Stock Movements": "Stock Movements",
  "Stock History": "Stock History",
  "Add Movement": "Add Movement",
  "Movement Type": "Movement Type",
  "Stock In": "Stock In",
  "Stock Out": "Stock Out",
  Adjustment: "Adjustment",
  Transfer: "Transfer",
  Sale: "Sale",
  Return: "Return",
  Damaged: "Damaged",
  Expired: "Expired",
  "Initial Stock": "Initial Stock",
  "Stock Before": "Stock Before",
  "Stock After": "Stock After",
  // removed duplicate: "Unit Cost"
  "Reference Type": "Reference Type",
  "Reference ID": "Reference ID",
  "Batch Number": "Batch Number",
  "Expiry Date": "Expiry Date",
  "Movement recorded": "Movement recorded",
  "Insufficient stock": "Insufficient stock",

  // Inventory Categories
  Categories: "Categories",
  "Add Category": "Add Category",
  "Edit Category": "Edit Category",
  "Category Name": "Category Name",
  "Parent Category": "Parent Category",
  "Sort Order": "Sort Order",
  "No categories yet": "No categories yet",
  "Category saved": "Category saved",
  "Category deleted": "Category deleted",

  // Purchase Orders
  // removed duplicate: "Purchase Orders"
  "Purchase Order": "Purchase Order",
  "Add Purchase Order": "Add Purchase Order",
  "Edit Purchase Order": "Edit Purchase Order",
  "Order Number": "Order Number",
  "Order Date": "Order Date",
  "Expected Date": "Expected Date",
  "Received Date": "Received Date",
  "Order Status": "Order Status",
  Draft: "Draft",
  // removed duplicate: Pending
  Approved: "Approved",
  Ordered: "Ordered",
  "Partial Delivery": "Partial Delivery",
  Received: "Received",
  // removed duplicate: Cancelled
  Closed: "Closed",
  Subtotal: "Subtotal",
  "Tax Amount": "Tax Amount",
  "Shipping Cost": "Shipping Cost",
  "Discount Amount": "Discount Amount",
  // removed duplicate: Total
  // removed duplicate: "Payment Status"
  // removed duplicate: Unpaid
  // removed duplicate: "Partially Paid"
  // removed duplicate: Paid
  "Order Items": "Order Items",
  "Add Order Item": "Add Order Item",
  "Quantity Ordered": "Quantity Ordered",
  "Quantity Received": "Quantity Received",
  "Unit Price": "Unit Price",
  "Discount %": "Discount %",
  "Tax Rate": "Tax Rate",
  "Line Total": "Line Total",
  "Receive Items": "Receive Items",
  "Receive Delivery": "Receive Delivery",
  "Receipt Number": "Receipt Number",
  "No purchase orders yet": "No purchase orders yet",
  "Order saved": "Order saved",
  "Order cancelled": "Order cancelled",
  "Items received": "Items received",
  "Cannot receive more than ordered": "Cannot receive more than ordered",
  "Shipping Address": "Shipping Address",
  "Internal Notes": "Internal Notes",
  "Approve Order": "Approve Order",
  "Mark as Ordered": "Mark as Ordered",

  // Product Components (BOM)
  Components: "Components",
  "Product Components": "Product Components",
  "Inventory Components": "Inventory Components",
  "Bill of Materials": "Bill of Materials",
  "Link inventory items to this product":
    "Link inventory items to this product",
  "Add Component": "Add Component",
  "Remove Component": "Remove Component",
  "Quantity Required": "Quantity Required",
  "Waste %": "Waste %",
  "Component Cost": "Component Cost",
  "Total Component Cost": "Total Component Cost",
  "No components linked": "No components linked",
  "Component added": "Component added",
  "Component removed": "Component removed",
  "Components saved": "Components saved",
  "Used in Products": "Used in Products",
  "This inventory item is used in the following products":
    "This inventory item is used in the following products",

  // Purchase Orders Service - Additional translations
  "Manage supplier orders and receiving":
    "Manage supplier orders and receiving",
  "New Order": "New Order",
  "Not submitted": "Not submitted",
  "Pending/Approved": "Pending/Approved",
  "Awaiting order": "Awaiting order",
  "Ordered/Partial": "Ordered/Partial",
  "Awaiting delivery": "Awaiting delivery",
  Completed: "Completed",
  "Pending Value": "Pending Value",
  "Outstanding orders": "Outstanding orders",
  "Loading purchase orders...": "Loading purchase orders...",
  "Failed to load purchase orders. Please try again.":
    "Failed to load purchase orders. Please try again.",
  "All Purchase Orders": "All Purchase Orders",
  "Active Orders": "Active Orders",
  "Pending delivery": "Pending delivery",
  "Completed orders": "Completed orders",

  // Purchase Orders Table - Additional translations
  "Search orders...": "Search orders...",
  "All Statuses": "All Statuses",
  "All Suppliers": "All Suppliers",
  Partial: "Partial",
  "Order #": "Order #",
  // removed duplicate: Supplier
  // removed duplicate: Date
  // removed duplicate: Items
  // removed duplicate: Status
  // removed duplicate: Actions
  "Open menu": "Open menu",
  // removed duplicate: "View Details"
  // removed duplicate: Edit
  "Submit for Approval": "Submit for Approval",
  Approve: "Approve",
  // removed duplicate: Delete
  "Cancel Order": "Cancel Order",
  Orders: "Orders",
  orders: "orders",
  "Delete Purchase Order?": "Delete Purchase Order?",
  "Cancel Purchase Order?": "Cancel Purchase Order?",
  "No orders match your filters": "No orders match your filters",
  "No purchase orders yet. Create your first order!":
    "No purchase orders yet. Create your first order!",
  "Purchase order deleted successfully": "Purchase order deleted successfully",
  "Purchase order cancelled successfully":
    "Purchase order cancelled successfully",
  "Failed to delete purchase order. Please try again.":
    "Failed to delete purchase order. Please try again.",
  "Order status updated successfully": "Order status updated successfully",
  "Failed to update order status. Please try again.":
    "Failed to update order status. Please try again.",
  "Change status": "Change status",
  "Change payment status": "Change payment status",
  "Payment status updated successfully": "Payment status updated successfully",
  "Failed to update payment status. Please try again.":
    "Failed to update payment status. Please try again.",

  // Purchase Order Dialog - Additional translations
  "View Purchase Order": "View Purchase Order",
  "New Purchase Order": "New Purchase Order",
  Order: "Order",
  "Create a new purchase order to suppliers":
    "Create a new purchase order to suppliers",
  // removed duplicate: "Basic Info"
  Shipping: "Shipping",
  // removed duplicate: "Select supplier"
  "Expected Delivery": "Expected Delivery",
  // removed duplicate: "Supplier Details"
  // removed duplicate: Name
  // removed duplicate: Phone
  // removed duplicate: "Tax ID"
  "Notes visible to supplier": "Notes visible to supplier",
  "Internal notes (not visible to supplier)":
    "Internal notes (not visible to supplier)",
  // removed duplicate: "Add Item"
  "Search inventory items...": "Search inventory items...",
  "No items added yet. Search and add items above.":
    "No items added yet. Search and add items above.",
  Item: "Item",
  Qty: "Qty",
  // removed duplicate: Price
  "VAT %": "VAT %",
  // removed duplicate: Tax
  Discount: "Discount",
  "Delivery address": "Delivery address",
  "Delivery location": "Delivery location",
  "Select method": "Select method",
  // removed duplicate: Cash
  "Credit Card": "Credit Card",
  Check: "Check",
  Credit: "Credit",
  "Order Discount": "Order Discount",
  "Payment Summary": "Payment Summary",
  "Order Total": "Order Total",
  Close: "Close",
  "Update Order": "Update Order",
  "Create Order": "Create Order",
  "Validation Error": "Validation Error",
  "Please select a supplier": "Please select a supplier",
  "Please add at least one item": "Please add at least one item",
  "Purchase order updated successfully": "Purchase order updated successfully",
  "Purchase order created successfully": "Purchase order created successfully",
  "Failed to save purchase order. Please try again.":
    "Failed to save purchase order. Please try again.",

  // Receive Items Dialog - Additional translations
  "Record received items from this purchase order":
    "Record received items from this purchase order",
  "All items in this order have been fully received.":
    "All items in this order have been fully received.",
  "Clear All": "Clear All",
  "Receive All Remaining": "Receive All Remaining",
  Remaining: "Remaining",
  "To Receive": "To Receive",
  "Receipt Notes": "Receipt Notes",
  "Notes about this receipt (optional)": "Notes about this receipt (optional)",
  "Receipt Summary": "Receipt Summary",
  "Items to receive": "Items to receive",
  items: "items",
  "Total quantity": "Total quantity",
  "After receiving": "After receiving",
  "Order Complete": "Order Complete",
  "Partial Receipt": "Partial Receipt",
  "Processing...": "Processing...",
  "Please enter quantities to receive": "Please enter quantities to receive",
  "All items received. Order completed!":
    "All items received. Order completed!",
  "Items received successfully": "Items received successfully",
  "Failed to receive items. Please try again.":
    "Failed to receive items. Please try again.",
  "Failed to load order details": "Failed to load order details",

  // Product Components Manager - Additional translations
  "Bill of Materials (BOM)": "Bill of Materials (BOM)",
  "Link inventory items as components of this product to track material costs and calculate profit margins.":
    "Link inventory items as components of this product to track material costs and calculate profit margins.",
  Stock: "Stock",
  "No inventory items found matching your search.":
    "No inventory items found matching your search.",
  "No components added yet.": "No components added yet.",
  "Search and add inventory items as components above.":
    "Search and add inventory items as components above.",
  "Unit Cost": "Unit Cost",
  "Low stock": "Low stock",
  "Cost Summary": "Cost Summary",
  "Gross Profit": "Gross Profit",
  "Profit Margin": "Profit Margin",
  "Low margin": "Low margin",
  "Remove Component?": "Remove Component?",
  "This will remove the component from this product. This action cannot be undone.":
    "This will remove the component from this product. This action cannot be undone.",
  "Removing...": "Removing...",
  "Component added successfully": "Component added successfully",
  "Component removed successfully": "Component removed successfully",
  "Failed to add component. Please try again.":
    "Failed to add component. Please try again.",
  "Failed to remove component. Please try again.":
    "Failed to remove component. Please try again.",
  "Failed to load components. Please try again.":
    "Failed to load components. Please try again.",

  // UI Mode
  "Interface Mode": "Interface Mode",
  "Expert Mode": "Expert Mode",
  "Web UI Settings": "Web UI Settings",
  "Account Settings": "Account Settings",
  "Configure the appearance and behavior of the application":
    "Configure the appearance and behavior of the application",
  "Manage your account and security settings":
    "Manage your account and security settings",

  // Social Sign-In
  or: "or",
  "Continue with Google": "Continue with Google",
  "Continue with Microsoft": "Continue with Microsoft",
  "Continue with Facebook": "Continue with Facebook",
  "Sign in with Passkey": "Sign in with Passkey",
  "Social sign-in failed. Please try again.":
    "Social sign-in failed. Please try again.",
  "Signing in...": "Signing in...",

  // Linked Accounts (Account Settings)
  "Linked Accounts": "Linked Accounts",
  "Manage social sign-in accounts linked to your profile":
    "Manage social sign-in accounts linked to your profile",
  "Link Account": "Link Account",
  Unlink: "Unlink",
  "Unlinking...": "Unlinking...",
  "Linking...": "Linking...",
  "Failed to link account. Please try again.":
    "Failed to link account. Please try again.",
  "The social account email does not match your account email. Contact support if you need to link a different email.":
    "The social account email does not match your account email. Contact support if you need to link a different email.",
  "This social account is already linked to another user.":
    "This social account is already linked to another user.",
  "Unable to link this account. Please try again.":
    "Unable to link this account. Please try again.",
  "Account unlinked successfully": "Account unlinked successfully",
  "Failed to unlink account": "Failed to unlink account",
  "Cannot unlink your only authentication method":
    "Cannot unlink your only authentication method",
  "Link your account with social providers for easier sign-in":
    "Link your account with social providers for easier sign-in",
  Google: "Google",
  Microsoft: "Microsoft",
  Facebook: "Facebook",
  "Linked on": "Linked on",
  "Failed to load linked accounts": "Failed to load linked accounts",

  // Session Manager (Account Settings)
  "Active Sessions": "Active Sessions",
  "Manage devices and sessions signed into your account":
    "Manage devices and sessions signed into your account",
  "Failed to load sessions": "Failed to load sessions",
  "Session revoked successfully": "Session revoked successfully",
  "Failed to revoke session": "Failed to revoke session",
  "All other sessions have been revoked":
    "All other sessions have been revoked",
  "Failed to revoke sessions": "Failed to revoke sessions",
  Current: "Current",
  "Last active": "Last active",
  Revoke: "Revoke",
  "Revoking...": "Revoking...",
  "Revoke all other sessions": "Revoke all other sessions",
  "Revoke all other sessions?": "Revoke all other sessions?",
  "This will sign out all other devices and browsers. Only your current session will remain active.":
    "This will sign out all other devices and browsers. Only your current session will remain active.",
  "Revoke all": "Revoke all",
  "No active sessions found": "No active sessions found",

  '" will be permanently removed. You will no longer be able to sign in with it.':
    '" will be permanently removed. You will no longer be able to sign in with it.',
  "6 one-time recovery codes for emergency access":
    "6 one-time recovery codes for emergency access",
  "Accommodation data and integrations are currently unavailable.":
    "Accommodation data and integrations are currently unavailable.",
  "Active Integrations": "Active Integrations",
  "Active Items": "Active Items",
  "Add Inventory Item": "Add Inventory Item",
  "Add Passkey": "Add Passkey",
  "Add categories to organize your inventory items":
    "Add categories to organize your inventory items",
  "Add your first booking or connect integrations to start importing reservations.":
    "Add your first booking or connect integrations to start importing reservations.",
  "Add your first customer to start tracking relationships and sales history.":
    "Add your first customer to start tracking relationships and sales history.",
  "Add your first supplier to start building procurement workflows.":
    "Add your first supplier to start building procurement workflows.",
  Added: "Added",
  "Adjust Stock": "Adjust Stock",
  "Adjustment Type": "Adjustment Type",
  "All Categories": "All Categories",
  "All Status": "All Status",
  "All Stock": "All Stock",
  "Allow stock to go below zero": "Allow stock to go below zero",
  "An error occurred while loading core data. Please retry.":
    "An error occurred while loading core data. Please retry.",
  "An error occurred while loading dashboard metrics. Please retry.":
    "An error occurred while loading dashboard metrics. Please retry.",
  "Are you sure you want to delete this category? This action cannot be undone.":
    "Are you sure you want to delete this category? This action cannot be undone.",
  "Are you sure you want to delete this customer?":
    "Are you sure you want to delete this customer?",
  "Are you sure you want to delete this inventory item? This action cannot be undone.":
    "Are you sure you want to delete this inventory item? This action cannot be undone.",
  "Are you sure you want to delete this passkey?":
    "Are you sure you want to delete this passkey?",
  Attempt: "Attempt",
  Back: "Back",
  "Batch/Lot": "Batch/Lot",
  "Batch/Lot Number": "Batch/Lot Number",
  "Booking data and platform sync keep existing behavior with clearer task framing.":
    "Booking data and platform sync keep existing behavior with clearer task framing.",
  "Browse official template references, then curate your own catalog for fast POS entry.":
    "Browse official template references, then curate your own catalog for fast POS entry.",
  "Build your catalog and standard pricing":
    "Build your catalog and standard pricing",
  CRM: "CRM",
  "Cannot delete category with items": "Cannot delete category with items",
  Catalog: "Catalog",
  "Catalog and template management": "Catalog and template management",
  "Category added successfully": "Category added successfully",
  "Category deleted successfully": "Category deleted successfully",
  "Category name": "Category name",
  "Category updated successfully": "Category updated successfully",
  "Choose a new name for this passkey.": "Choose a new name for this passkey.",
  "Click 'Add Supplier' to link suppliers to this item":
    "Click 'Add Supplier' to link suppliers to this item",
  Code: "Code",
  "Collapse sidebar": "Collapse sidebar",
  Connection: "Connection",
  Core: "Core",
  "Create a purchase order once suppliers and items are ready.":
    "Create a purchase order once suppliers and items are ready.",
  "Create your first inventory item to start tracking stock movements.":
    "Create your first inventory item to start tracking stock movements.",
  "Customer records are temporarily unavailable.":
    "Customer records are temporarily unavailable.",
  "Delete Category": "Delete Category",
  "Delete Item": "Delete Item",
  "Delete Passkey": "Delete Passkey",
  "Delete category": "Delete category",
  "Delete sale": "Delete sale",
  "Delete supplier": "Delete supplier",
  "Deleting...": "Deleting...",
  "Description (optional)": "Description (optional)",
  Details: "Details",
  Disable: "Disable",
  Discontinued: "Discontinued",
  "Discount must be zero or positive": "Discount must be zero or positive",
  Edit: "Edit",
  "Edit Inventory Item": "Edit Inventory Item",
  "Edit Profile": "Edit Profile",
  "Edit item": "Edit item",
  "Edit sale": "Edit sale",
  "Edit supplier": "Edit supplier",
  Enable: "Enable",
  "Enable stock tracking for this item": "Enable stock tracking for this item",
  "Enter 6-digit code": "Enter 6-digit code",
  "Enter a 6-digit code from your authenticator app":
    "Enter a 6-digit code from your authenticator app",
  "Enter barcode": "Enter barcode",
  "Enter guest country": "Enter guest country",
  "Enter guest email": "Enter guest email",
  "Enter guest phone": "Enter guest phone",
  "Enter item description": "Enter item description",
  "Enter item name": "Enter item name",
  "Enter net amount": "Enter net amount",
  "Enter passkey name": "Enter passkey name",
  "Enter the 6-digit code from your authenticator app to confirm setup":
    "Enter the 6-digit code from your authenticator app to confirm setup",
  "Enter your password to disable 2FA": "Enter your password to disable 2FA",
  "Expand sidebar": "Expand sidebar",
  "External change": "External change",
  "Failed to add category": "Failed to add category",
  "Failed to add item": "Failed to add item",
  "Failed to add passkey": "Failed to add passkey",
  "Failed to adjust stock": "Failed to adjust stock",
  "Failed to connect Gmail": "Failed to connect Gmail",
  "Failed to delete category": "Failed to delete category",
  "Failed to delete item": "Failed to delete item",
  "Failed to delete passkey": "Failed to delete passkey",
  "Failed to load bookings. Please try again.":
    "Failed to load bookings. Please try again.",
  "Failed to load inventory data. Please try again.":
    "Failed to load inventory data. Please try again.",
  "Failed to load passkeys": "Failed to load passkeys",
  "Failed to load supplier and order data. Please refresh and try again.":
    "Failed to load supplier and order data. Please refresh and try again.",
  "Failed to load suppliers. Please try again.":
    "Failed to load suppliers. Please try again.",
  "Failed to process bookings. Please try again.":
    "Failed to process bookings. Please try again.",
  "Failed to rename passkey": "Failed to rename passkey",
  "Failed to update category": "Failed to update category",
  "Failed to update item": "Failed to update item",
  "Failed to update profile.": "Failed to update profile.",
  "Failed to validate catalog item.": "Failed to validate catalog item.",
  "Failed to validate manual template details.":
    "Failed to validate manual template details.",
  "Failed to verify code": "Failed to verify code",
  "Give your passkey a name to identify it later.":
    "Give your passkey a name to identify it later.",
  "Guest Country": "Guest Country",
  "Guest Email": "Guest Email",
  "Guest Phone": "Guest Phone",
  Hospitality: "Hospitality",
  "How LM Korvin stores, processes and protects account and transaction data.":
    "How LM Korvin stores, processes and protects account and transaction data.",
  IBAN: "IBAN",
  "In Stock": "In Stock",
  Initial: "Initial",
  Insights: "Insights",
  "Invalid Gmail OAuth redirect URL": "Invalid Gmail OAuth redirect URL",
  "Invalid username": "Invalid username",
  "Inventory Categories": "Inventory Categories",
  "Inventory Value": "Inventory Value",
  "Item added successfully": "Item added successfully",
  "Item deleted successfully": "Item deleted successfully",
  "Item name is required": "Item name is required",
  "Item updated successfully": "Item updated successfully",
  Items: "Items",
  "Last connected": "Last connected",
  "Last disconnect": "Last disconnect",
  "Last event": "Last event",
  "Lead Time (days)": "Lead Time (days)",
  Line: "Line",
  "Link suppliers to this inventory item":
    "Link suppliers to this inventory item",
  Live: "Live",
  "Loading passkeys...": "Loading passkeys...",
  "Loading stock movements...": "Loading stock movements...",
  "Loading suppliers...": "Loading suppliers...",
  "Low Stock": "Low Stock",
  "Manage customer information": "Manage customer information",
  "Manage inventory items": "Manage inventory items",
  "Manage sales service": "Manage sales service",
  "Manage your inventory items and stock levels":
    "Manage your inventory items and stock levels",
  "Manage your suppliers, record daily sales and track outstanding bills from a single workspace.":
    "Manage your suppliers, record daily sales and track outstanding bills from a single workspace.",
  "Min Order Qty": "Min Order Qty",
  "Name is required": "Name is required",
  Navigation: "Navigation",
  "Negative stock not allowed": "Negative stock not allowed",
  "New Category": "New Category",
  "New Stock": "New Stock",
  "New Stock Level": "New Stock Level",
  "New stock": "New stock",
  No: "No",
  "No bills have been recorded yet.": "No bills have been recorded yet.",
  "No bookings available": "No bookings available",
  "No category": "No category",
  "No customers yet": "No customers yet",
  "No inventory items yet. Add your first item to get started.":
    "No inventory items yet. Add your first item to get started.",
  "No items found matching your filters":
    "No items found matching your filters",
  "No movements found matching your filters":
    "No movements found matching your filters",
  "No payment method records are available for this month.":
    "No payment method records are available for this month.",
  "No revenue records are available for the selected timeframe.":
    "No revenue records are available for the selected timeframe.",
  "No sales data exists for this seasonal window yet.":
    "No sales data exists for this seasonal window yet.",
  "No sales or bills have been recorded yet. Add entries to unlock dashboard analytics.":
    "No sales or bills have been recorded yet. Add entries to unlock dashboard analytics.",
  "No stock movements recorded yet": "No stock movements recorded yet",
  "No suppliers available yet": "No suppliers available yet",
  "No suppliers available. Add suppliers first.":
    "No suppliers available. Add suppliers first.",
  "Failed to load supplier links.": "Failed to load supplier links.",
  "Failed to link supplier.": "Failed to link supplier.",
  "Failed to remove supplier link.": "Failed to remove supplier link.",
  "No suppliers found matching your filters":
    "No suppliers found matching your filters",
  "No suppliers found. Add your first supplier to get started.":
    "No suppliers found. Add your first supplier to get started.",
  "No suppliers linked yet": "No suppliers linked yet",
  "No suppliers yet. Add your first supplier to get started.":
    "No suppliers yet. Add your first supplier to get started.",
  "Number of Guests": "Number of Guests",
  Offline: "Offline",
  "Operational modules": "Operational modules",
  "Organize your inventory items into categories":
    "Organize your inventory items into categories",
  "Out of Stock": "Out of Stock",
  "Passkey Name (optional)": "Passkey Name (optional)",
  "Passkey deleted": "Passkey deleted",
  "Passkey registered successfully": "Passkey registered successfully",
  "Passkey renamed": "Passkey renamed",
  "Passkey sign-in failed": "Passkey sign-in failed",
  Passkeys: "Passkeys",
  "Password changed successfully. Other sessions have been revoked.":
    "Password changed successfully. Other sessions have been revoked.",
  "Phone number is required when country code is selected":
    "Phone number is required when country code is selected",
  "Please complete the security check": "Please complete the security check",
  "Please enter a valid backup code": "Please enter a valid backup code",
  "Please enter a valid quantity": "Please enter a valid quantity",
  "Please provide valid numeric values.":
    "Please provide valid numeric values.",
  "Please review booking details": "Please review booking details",
  "Please review item details": "Please review item details",
  "Please review selling details": "Please review selling details",
  "Please review purchase order details":
    "Please review purchase order details",
  "Please review receipt quantities": "Please review receipt quantities",
  "Please review supplier details": "Please review supplier details",
  Preferred: "Preferred",
  "Preferred Supplier": "Preferred Supplier",
  Pricing: "Pricing",
  "Sell this inventory item": "Sell this inventory item",
  "Creates or updates a linked catalog item used in sales.":
    "Creates or updates a linked catalog item used in sales.",
  Sellable: "Sellable",
  "Linked catalog item": "Linked catalog item",
  "Catalog identity source": "Catalog identity source",
  "Use template": "Use template",
  "Manual category": "Manual category",
  "Linked selling price": "Linked selling price",
  "Set a selling price in the Pricing tab":
    "Set a selling price in the Pricing tab",
  "Catalog template": "Catalog template",
  "Select a template": "Select a template",
  "Keep this off if the item should stay inventory-only and not appear in sales.":
    "Keep this off if the item should stay inventory-only and not appear in sales.",
  "Selling price is required when the item is sellable":
    "Selling price is required when the item is sellable",
  "Select a catalog template for the sellable item":
    "Select a catalog template for the sellable item",
  "Use this when the linked catalog item is produced internally.":
    "Use this when the linked catalog item is produced internally.",
  Procurement: "Suppliers & Orders",
  "Profile controls and multi-factor authentication are grouped into one security workspace.":
    "Profile controls and multi-factor authentication are grouped into one security workspace.",
  "Profile updated": "Profile updated",
  "Profiles, order history and sales contribution remain unchanged with clearer visual hierarchy.":
    "Profiles, order history and sales contribution remain unchanged with clearer visual hierarchy.",
  "Profit per unit": "Profit per unit",
  "Protect your account with an authenticator app and backup codes":
    "Protect your account with an authenticator app and backup codes",
  Quantity: "Quantity",
  "Quantity must be greater than zero": "Quantity must be greater than zero",
  Rate: "Rate",
  "Realtime updates active": "Realtime updates active",
  "Realtime updates unavailable": "Realtime updates unavailable",
  Reason: "Reason",
  "Reason for adjustment...": "Reason for adjustment...",
  Reconnecting: "Reconnecting",
  "Reconnecting to server...": "Reconnecting to server...",
  Reconnects: "Reconnects",
  "Record deleted": "Record deleted",
  "Register Passkey": "Register Passkey",
  Registering: "Registering...",
  "Remove component": "Remove component",
  "Remove contact": "Remove contact",
  "Remove item": "Remove item",
  "Remove supplier": "Remove supplier",
  Rename: "Rename",
  "Rename Passkey": "Rename Passkey",
  Role: "Role",
  "SKU is required": "SKU is required",
  "Sale ID": "Sale ID",
  "Sale total for": "Sale total for",
  Save: "Save",
  "Save Changes": "Save Changes",
  "Search by notes or batch number...": "Search by notes or batch number...",
  "Search by public ID, notes or batch number...":
    "Search by public ID, notes or batch number...",
  "Search items (name, SKU, barcode)...":
    "Search items (name, SKU, barcode)...",
  "Search items (public ID, name, SKU, barcode)...":
    "Search items (public ID, name, SKU, barcode)...",
  "Select a catalog item": "Select a catalog item",
  "Select category": "Select category",
  Sell: "Sell",
  "Set To": "Set To",
  "Set the initial stock quantity when creating a new item":
    "Set the initial stock quantity when creating a new item",
  "Sign in securely with biometrics or security keys":
    "Sign in securely with biometrics or security keys",
  "Stock Settings": "Stock Settings",
  "Stock Status": "Stock Status",
  "Stock adjusted successfully": "Stock adjusted successfully",
  "Stock visibility, movement history and replenishment actions are preserved with clearer card grouping.":
    "Stock visibility, movement history and replenishment actions are preserved with clearer card grouping.",
  "Storage Location": "Storage Location",
  "Supplier SKU": "Supplier SKU",
  "Supplier balances will appear once bills are added.":
    "Supplier balances will appear once bills are added.",
  "Supplier's product code": "Supplier's product code",
  "Suppliers, daily sales and bills in one view":
    "Suppliers, daily sales and bills in one view",
  "Switch between high-level revenue signals and granular customer transaction history.":
    "Switch between high-level revenue signals and granular customer transaction history.",
  "Sync completed successfully": "Sync completed successfully",
  Synced: "Synced",
  "The booking you are editing was deleted by another session.":
    "The booking you are editing was deleted by another session.",
  "The catalog item you are editing was deleted by another session.":
    "The catalog item you are editing was deleted by another session.",
  "The customer you are editing was deleted by another session.":
    "The customer you are editing was deleted by another session.",
  "The inventory module could not be initialized at this time.":
    "The inventory module could not be initialized at this time.",
  "The item you are editing was deleted by another session.":
    "The item you are editing was deleted by another session.",
  'The passkey "': 'The passkey "',
  "The record you are editing was deleted by another session.":
    "The record you are editing was deleted by another session.",
  "The sale you are editing was deleted by another session.":
    "The sale you are editing was deleted by another session.",
  "The supplier has been created successfully.":
    "The supplier has been created successfully.",
  "Theme and language controls are token-driven to keep light and dark parity.":
    "Theme and language controls are token-driven to keep light and dark parity.",
  "This adjustment would result in negative stock":
    "This adjustment would result in negative stock",
  "This booking was updated by another session. Close and reopen to see changes.":
    "This booking was updated by another session. Close and reopen to see changes.",
  "This catalog item was updated by another session. Close and reopen to see changes.":
    "This catalog item was updated by another session. Close and reopen to see changes.",
  "This customer was updated by another session. Close and reopen to see changes.":
    "This customer was updated by another session. Close and reopen to see changes.",
  "This item was updated by another session. Close and reopen to see changes.":
    "This item was updated by another session. Close and reopen to see changes.",
  "This receipt will complete the order. All ordered items will be fully received and stock levels will be updated.":
    "This receipt will complete the order. All ordered items will be fully received and stock levels will be updated.",
  "This record was modified by another session. Close and reopen to see the latest data.":
    "This record was modified by another session. Close and reopen to see the latest data.",
  "This record was updated by another session. Close and reopen to see changes.":
    "This record was updated by another session. Close and reopen to see changes.",
  "This sale was updated by another session. Close and reopen to see changes.":
    "This sale was updated by another session. Close and reopen to see changes.",
  "This will cancel the purchase order. The order will be marked as cancelled but not deleted.":
    "This will cancel the purchase order. The order will be marked as cancelled but not deleted.",
  "This will permanently delete the draft order. This action cannot be undone.":
    "This will permanently delete the draft order. This action cannot be undone.",
  "Total Daily Revenue": "Total Daily Revenue",
  "Total Items": "Total Items",
  "Total Paid": "Total Paid",
  "Total Suppliers": "Total Suppliers",
  "Unable to load this page right now.": "Unable to load this page right now.",
  "Unit price must be valid": "Unit price must be valid",
  Unknown: "Unknown",
  "Unnamed passkey": "Unnamed passkey",
  "Update Item": "Update Item",
  "Update inventory stock levels": "Update inventory stock levels",
  "Use an app like Google Authenticator or Authy":
    "Use an app like Google Authenticator or Authy",
  "Use stock adjustment to modify current stock levels":
    "Use stock adjustment to modify current stock levels",
  "Vendor master data and purchasing cycles remain unchanged, now with tighter hierarchy for dense workflows.":
    "Vendor master data and purchasing cycles remain unchanged, now with tighter hierarchy for dense workflows.",
  "Verify & Enable": "Verify & Enable",
  "Verify Authenticator": "Verify Authenticator",
  "View and manage your customer profiles and purchase history.":
    "View and manage your customer profiles and purchase history.",
  Yes: "Yes",
  "Your profile has been updated successfully.":
    "Your profile has been updated successfully.",
  "e.g. MacBook Touch ID, YubiKey": "e.g. MacBook Touch ID, YubiKey",
  "e.g., ITEM-001": "e.g., ITEM-001",
  "e.g., Warehouse A, Shelf B3": "e.g., Warehouse A, Shelf B3",
  "https://example.com": "https://example.com",
  Breadcrumb: "Breadcrumb",
  "Close menu": "Close menu",
  Features: "Features",
  "Get Started": "Get Started",
  "Go to next page": "Go to next page",
  "Go to previous page": "Go to previous page",
  Home: "Home",
  Launch: "Launch",
  More: "More",
  "More pages": "More pages",
  "Next slide": "Next slide",
  Pagination: "Pagination",
  "Previous slide": "Previous slide",
  "Request Access": "Request Access",
  "Start Free": "Start Free",
  "Toggle Sidebar": "Toggle Sidebar",
  "View Product": "View Product",
  "View all features": "View all features",
  "View plans": "View plans",
  more: "more",
  movements: "movements",
  myDATA: "myDATA",
  reserved: "reserved",
  suppliers: "suppliers",
  "Registering...": "Registering...",
  Filters: "Filters",
  Columns: "Columns",
  "Copy ID": "Copy ID",
  "Copy name": "Copy name",
  "Copy phone": "Copy phone",
  "Reset columns": "Reset columns",
  "Clear all": "Clear all",
  Clear: "Clear",

  // Signup flow
  "Sign Up": "Sign Up",
  "Create your account": "Create your account",
  "Enter your email address": "Enter your email address",
  "Send Verification Code": "Send Verification Code",
  "Sending...": "Sending...",
  "Enter verification code": "Enter verification code",
  "We sent a 6-digit code to": "We sent a 6-digit code to",
  "Didn't receive the code?": "Didn't receive the code?",
  "Resend Code": "Resend Code",
  "Resend in": "Resend in",
  "Complete Your Account": "Complete Your Account",
  "Set up your profile to get started": "Set up your profile to get started",
  "Enter a username": "Enter a username",
  "LM Korvin encourages secure, passwordless authentication. You can sign in anytime using an email code, passkeys, or your connected social accounts.":
    "LM Korvin encourages secure, passwordless authentication. You can sign in anytime using an email code, passkeys, or your connected social accounts.",
  "I'd like to set a password": "I'd like to set a password",
  "Passwords are optional. Email code sign-in is always available as a secure alternative.":
    "Passwords are optional. Email code sign-in is always available as a secure alternative.",
  "Confirm password": "Confirm password",
  "Passwords do not match": "Passwords do not match",
  "Password must be at least 10 characters":
    "Password must be at least 10 characters",
  "Secure sign-in methods": "Secure sign-in methods",
  "Optionally connect additional sign-in methods. You can also do this later from Account Settings.":
    "Optionally connect additional sign-in methods. You can also do this later from Account Settings.",
  "Connect Google": "Connect Google",
  "Connect Microsoft": "Connect Microsoft",
  "Connect Facebook": "Connect Facebook",
  "Complete Setup": "Complete Setup",
  "Completing...": "Completing...",
  "Account Created!": "Account Created!",
  "Your account has been created successfully.":
    "Your account has been created successfully.",
  "You can configure two-factor authentication (MFA) from Account Settings for additional security.":
    "You can configure two-factor authentication (MFA) from Account Settings for additional security.",
  "You can connect additional sign-in methods (passkeys, social accounts) from Account Settings at any time.":
    "You can connect additional sign-in methods (passkeys, social accounts) from Account Settings at any time.",
  "Go to Dashboard": "Go to Dashboard",
  "Don't have an account?": "Don't have an account?",
  "Already have an account?": "Already have an account?",
  "Log in": "Log in",
  "Create Account": "Create Account",
  "Creating account...": "Creating account...",
  "Confirm your password": "Confirm your password",
  "Create a password": "Create a password",
  "Sign up to get started with LM Korvin":
    "Sign up to get started with LM Korvin",
  "An account with this email already exists.":
    "An account with this email already exists.",
  "Signup failed. Please try again.": "Signup failed. Please try again.",
  "Valid email is required": "Valid email is required",
  "Email is required": "Email is required",
  "First name and last name are required":
    "First name and last name are required",
  "Password does not meet all requirements":
    "Password does not meet all requirements",
  "If an account exists for this email, a code has been sent. Please check your inbox.":
    "If an account exists for this email, a code has been sent. Please check your inbox.",
  "If an account exists for this email, a reset code has been sent.":
    "If an account exists for this email, a reset code has been sent.",

  // Email OTP sign-in
  "Sign in with Email Code": "Sign in with Email Code",
  "Send Code": "Send Code",
  "Enter your email": "Enter your email",
  "e.g. user@example.com": "e.g. user@example.com",
  "e.g. Alex": "e.g. Alex",
  "e.g. Papadopoulos": "e.g. Papadopoulos",
  "Enter the 6-digit code sent to your email":
    "Enter the 6-digit code sent to your email",
  "Back to password login": "Back to password login",
  "Code sent! Check your email.": "Code sent! Check your email.",
  "Verifying code...": "Verifying code...",
  "Invalid or expired code": "Invalid or expired code",

  // Password reset via OTP
  "Forgot password?": "Forgot password?",
  "Reset Password": "Reset Password",
  "Reset your password": "Reset your password",
  "Enter your email to receive a reset code":
    "Enter your email to receive a reset code",
  "Enter the 6-digit code to reset your password":
    "Enter the 6-digit code to reset your password",
  "Set your new password": "Set your new password",
  "Send Reset Code": "Send Reset Code",
  "Reset code sent! Check your email.": "Reset code sent! Check your email.",
  "Resetting password...": "Resetting password...",
  "Password does not meet requirements": "Password does not meet requirements",
  "Password reset successful!": "Password reset successful!",
  "You can now log in with your new password.":
    "You can now log in with your new password.",
  "Failed to reset password": "Failed to reset password",
  "Failed to send reset code": "Failed to send reset code",
  "Back to login": "Back to login",

  // Auth hardening — signup cooldown/abort
  "Too many signup attempts. Please try again in {min} minutes.":
    "Too many signup attempts. Please try again in {min} minutes.",
  "Signup flow expired. Please start again.":
    "Signup flow expired. Please start again.",

  // Auth hardening — password reset cooldown/expire
  "Too many reset attempts. Please try again in {min} minutes.":
    "Too many reset attempts. Please try again in {min} minutes.",
  "Password reset expired. Please start again.":
    "Password reset expired. Please start again.",

  // Auth hardening — social login for non-onboarded users
  "This social account is not linked to an active LM Korvin account. Please sign up first or log in with your credentials.":
    "This social account is not linked to an active LM Korvin account. Please sign up first or log in with your credentials.",

  // ── Organization & Onboarding ──────────────────────────────────────
  Organization: "Organization",
  "Organization Settings": "Organization Settings",
  "Organization Name": "Organization Name",
  "Organization Data Management": "Organization Data Management",
  "Create Organization": "Create Organization",
  "Creating organization...": "Creating organization...",
  "Organization created successfully": "Organization created successfully",
  "Complete your organization setup to start using LM Korvin.":
    "Complete your organization setup to start using LM Korvin.",
  "Set up your organization": "Set up your organization",
  "GEMI Lookup": "AFM Lookup",
  "Manual Entry": "Manual Entry",
  "GEMI Number": "GEMI Number",
  "Enter GEMI number": "Enter GEMI number",
  "Enter AFM": "Enter AFM",
  "Look up company": "Look up company",
  "Looking up...": "Looking up...",
  "Company data loaded successfully": "Company data loaded successfully",
  "Business not found": "Business not found",
  "Lookup failed. You can enter the data manually.":
    "Lookup failed. You can enter the data manually.",
  "Enter manually": "Enter manually",
  "Tax ID (AFM)": "Tax ID (AFM)",
  Profession: "Profession",
  Street: "Street",
  "Street Number": "Street Number",
  Region: "Region",
  General: "General",
  "Business Details": "Business Details",
  "Update organization details": "Update organization details",
  "Organization details updated": "Organization details updated",
  "Failed to update organization details":
    "Failed to update organization details",

  // ── Members & Roles ────────────────────────────────────────────────
  Members: "Members",
  "Manage members": "Manage members",
  "Invite Member": "Invite Member",
  "Invite a new member": "Invite a new member",
  "Email address": "Email address",
  "Select role": "Select role",
  "Send Invitation": "Send Invitation",
  "Invitation sent": "Invitation sent",
  "Invitation sent successfully": "Invitation sent successfully",
  "Failed to send invitation": "Failed to send invitation",
  "Remove Member": "Remove Member",
  "Are you sure you want to remove this member?":
    "Are you sure you want to remove this member?",
  "This will permanently remove the user from the orginization. This action cannot be undone.":
    "This will permanently remove the user from the orginization. This action cannot be undone.",
  "Member removed": "Member removed",
  "Failed to remove member": "Failed to remove member",
  "Change Role": "Change Role",
  "Confirm role change": "Confirm role change",
  "Role updated": "Role updated",
  "Failed to update role": "Failed to update role",
  "Review the role details below before saving this change.":
    "Review the role details below before saving this change.",
  "Cannot remove the organization owner":
    "Cannot remove the organization owner",
  "Only one owner per organization is allowed":
    "Only one owner per organization is allowed",
  "Current role": "Current role",
  "New role": "New role",
  "What this role allows": "What this role allows",
  Owner: "Owner",
  Admin: "Admin",
  Editor: "Editor",
  Viewer: "Viewer",
  owner: "Owner",
  admin: "Admin",
  editor: "Editor",
  viewer: "Viewer",
  "Full access to organization management and team access.":
    "Full access to organization management and team access.",
  "Invite members and change roles": "Invite members and change roles",
  "Update organization settings and shared configuration":
    "Update organization settings and shared configuration",
  "Can manage daily work without access to team administration.":
    "Can manage daily work without access to team administration.",
  "Create and update operational records":
    "Create and update operational records",
  "Work with catalog, customers, and sales":
    "Work with catalog, customers, and sales",
  "Read-only access for teammates who only need visibility.":
    "Read-only access for teammates who only need visibility.",
  "Review data, history, and shared records":
    "Review data, history, and shared records",
  "Cannot edit records or manage members":
    "Cannot edit records or manage members",

  // ── Notifications ──────────────────────────────────────────────────
  Notifications: "Notifications",
  "No notifications": "No notifications",
  "You have no pending notifications.": "You have no pending notifications.",
  "Organization Invitation": "Organization Invitation",
  "invited you to join": "invited you to join",
  as: "as",
  Accept: "Accept",
  Reject: "Reject",
  "Accepting...": "Accepting...",
  "Rejecting...": "Rejecting...",
  "Invitation accepted": "Invitation accepted",
  "Invitation rejected": "Invitation rejected",
  "Failed to accept invitation": "Failed to accept invitation",
  "Failed to reject invitation": "Failed to reject invitation",

  // ── Sidebar User Popup ─────────────────────────────────────────────
  Billing: "Billing",
  "Coming soon": "Coming soon",
  "Log out": "Log out",

  // ── Organization Settings Tabs ─────────────────────────────────────
  "Cash Register": "Cash Register",
  "Billing management will be available in a future update.":
    "Billing management will be available in a future update.",
  "Base Register Amount": "Base Register Amount",

  // ── Plan Limits ────────────────────────────────────────────────────
  "Organization limit reached": "Organization limit reached",
  "You have reached the maximum number of organizations for your plan.":
    "You have reached the maximum number of organizations for your plan.",

  // ── Missing Organization / Onboarding Strings ─────────────────────
  "Organization Setup": "Organization Setup",
  "Set up your business to start using LM Korvin":
    "Set up your business to start using LM Korvin",
  "Enter your GEMI number to auto-fill your business details":
    "Enter your AFM to auto-fill your business details",
  "Business data loaded successfully. Review and submit below.":
    "Business data loaded successfully. Review and submit below.",
  "GEMI number is required": "AFM is required",
  "GEMI lookup failed. Please try again or enter data manually.":
    "Business registry lookup failed. Please try again or enter data manually.",
  "Business registry lookup timed out. Please try again or enter details manually.":
    "Business registry lookup timed out. Please try again or enter details manually.",
  "Enter your GEMI code to auto-fill, or fill in the details manually below":
    "Enter your AFM to auto-fill, or fill in the details manually below",
  "Auto-filled from GEMI registry": "Auto-filled from Business Registry",
  "Enter competent GEMI service": "Enter competent GEMI service",
  "Registered from GEMI data": "Registered from GEMI data",
  "This organization was registered from GEMI data and business details must be updated from the registry source.":
    "This organization was registered from GEMI data and business details must be updated from the registry source.",
  "Use the same business setup flow as first-time onboarding, including optional GEMI lookup.":
    "Use the same business setup flow as first-time onboarding, including optional AFM lookup.",
  "Network error. Please try again.": "Network error. Please try again.",
  "Company name is required": "Company name is required",
  "Failed to create organization": "Failed to create organization",
  "Searching...": "Searching...",
  "Enter business profession": "Enter business profession",
  "Enter street": "Enter street",
  "Enter number": "Enter number",
  "Enter region": "Enter region",
  "Team Members": "Team Members",
  "No organization": "No organization",
  "No pending notifications": "No pending notifications",
  from: "from",
  "Manage your organization": "Manage your organization",
  "Business details, team members, data management and billing.":
    "Business details, team members, data management and billing.",
  "Organization updated successfully": "Organization updated successfully",
  "Failed to update organization": "Failed to update organization",
  "Send an invitation to join this organization":
    "Send an invitation to join this organization",
  "Your organization's legal and contact information":
    "Your organization's legal and contact information",
  "Manage who has access to this organization":
    "Manage who has access to this organization",
  "Cash register updated": "Cash register updated",
  Number: "Number",
  "Billing and subscription management will be available in a future update.":
    "Billing and subscription management will be available in a future update.",
  "Sync conflict": "Sync conflict",
  "This record changed elsewhere. Your unsaved changes were kept for review.":
    "This record changed elsewhere. Your unsaved changes were kept for review.",
  "This record was deleted elsewhere. Your unsaved changes were kept for review.":
    "This record was deleted elsewhere. Your unsaved changes were kept for review.",
  "Current server version": "Current server version",
  "Reload current values": "Reload current values",
  "Reapply my changes": "Reapply my changes",
  "A change could not be saved. Please try again.":
    "A change could not be saved. Please try again.",
  "Some changes could not be saved. Please try again.":
    "Some changes could not be saved. Please try again.",
  // ── Vehicles operation ─────────────────────────────────────────────
  Vehicles: "Vehicles",
  "Manage vehicles, repair orders, appointments, sales listings and rentals":
    "Manage vehicles, repair orders, appointments, sales listings and rentals",
  "Schedule service appointments and configure appointment sale prompts":
    "Schedule service appointments and configure appointment sale prompts",
  "Service appointments and sale prompts":
    "Service appointments and sale prompts",
  "Staff scheduling and online booking": "Staff scheduling and online booking",
  "Manage staff availability, services, appointments and public booking":
    "Manage staff availability, services, appointments and public booking",
  "Create your organization first to schedule staff and accept bookings.":
    "Create your organization first to schedule staff and accept bookings.",
  "Choose a service before saving the appointment.":
    "Choose a service before saving the appointment.",
  "Choose a staff member before saving the appointment.":
    "Choose a staff member before saving the appointment.",
  "Pick a customer or enter details below":
    "Pick a customer or enter details below",
  "Anonymous client": "Anonymous client",
  "No contact details or confirmation email":
    "No contact details or confirmation email",
  "Send confirmation email to the client":
    "Send confirmation email to the client",
  "Confirmation email is unavailable for anonymous appointments.":
    "Confirmation email is unavailable for anonymous appointments.",
  "This customer has no email address.":
    "This customer has no email address.",
  "The appointment was saved and the confirmation email was sent.":
    "The appointment was saved and the confirmation email was sent.",
  "The appointment was saved, but outbound email is not configured.":
    "The appointment was saved, but outbound email is not configured.",
  "The appointment was saved, but the confirmation email could not be sent.":
    "The appointment was saved, but the confirmation email could not be sent.",
  "Appointment saved": "Appointment saved",
  "Customer name": "Customer name",
  "Add internal notes for the appointment":
    "Add internal notes for the appointment",
  "Select all": "Select all",
  "Select row": "Select row",
  "Day view": "Day view",
  "Week view": "Week view",
  "List view": "List view",
  "Lock appointment movement": "Lock appointment movement",
  "Allow appointment movement": "Allow appointment movement",
  Closure: "Closure",
  Unavailable: "Unavailable",
  "All locations": "All locations",
  "Schedule interaction mode": "Schedule interaction mode",
  "Locked mode": "Locked mode",
  "Appointment mode": "Appointment mode",
  "Closure mode": "Closure mode",
  "Schedule views": "Schedule views",
  "Closure moved": "Closure moved",
  "Add closure": "Add closure",
  "Edit closure": "Edit closure",
  "Delete closure?": "Delete closure?",
  "Closure deleted": "Closure deleted",
  "Couldn't delete closure": "Couldn't delete closure",
  "Choose a staff member before saving the closure.":
    "Choose a staff member before saving the closure.",
  "Pick a start and end time for the closure.":
    "Pick a start and end time for the closure.",
  "Optional closure notes": "Optional closure notes",
  "The closure was updated.": "The closure was updated.",
  "The closure was added to the schedule.":
    "The closure was added to the schedule.",
  "The closure was removed from the schedule.":
    "The closure was removed from the schedule.",
  "No staff selected": "No staff selected",
  "Select at least one staff member to view the schedule.":
    "Select at least one staff member to view the schedule.",
  "Not working": "Not working",
  "Search appointments": "Search appointments",
  "Delete Appointment": "Delete Appointment",
  "Appointment moved": "Appointment moved",
  "New appointment": "New appointment",
  "Couldn't move appointment": "Couldn't move appointment",
  "This staff member cannot perform the appointment topic.":
    "This staff member cannot perform the appointment topic.",
  "The staff member is not working during that time.":
    "The staff member is not working during that time.",
  "Appointments cannot be moved into the past.":
    "Appointments cannot be moved into the past.",
  "That time overlaps another appointment or closure.":
    "That time overlaps another appointment or closure.",
  "Choose one of the highlighted booking start times.":
    "Choose one of the highlighted booking start times.",
  "Appointment updated": "Appointment updated",
  "Appointment deleted": "Appointment deleted",
  "Couldn't update appointment": "Couldn't update appointment",
  "Couldn't delete appointment": "Couldn't delete appointment",
  "The appointment status was updated.": "The appointment status was updated.",
  "The appointment was added to the schedule.":
    "The appointment was added to the schedule.",
  "The appointment was removed from the schedule.":
    "The appointment was removed from the schedule.",
  "The appointment was updated.": "The appointment was updated.",
  "The schedule was updated with the new time and staff member.":
    "The schedule was updated with the new time and staff member.",
  "duration in minutes": "duration in minutes",
  "Room / resource": "Room / resource",
  "Optional room or resource": "Optional room or resource",
  "Optional bay or lift": "Optional bay or lift",
  "Vehicle (optional)": "Vehicle (optional)",
  "Link a vehicle if relevant": "Link a vehicle if relevant",
  "Service shop, garage, dealership and rentals — in one operation":
    "Service shop, garage, dealership and rentals — in one operation",
  "Repair Orders": "Repair Orders",
  "Service Appointments": "Service Appointments",
  "Sales Listings": "Sales Listings",
  "Rental Fleet": "Rental Fleet",
  Invoicing: "Invoicing",
  "Generated invoice documents": "Generated invoice documents",
  "Preview and download generated invoice documents":
    "Preview and download generated invoice documents",
  "Preview, download and remove generated invoice snapshots.":
    "Preview, download and remove generated invoice snapshots.",
  "Create your organization first to generate invoices.":
    "Create your organization first to generate invoices.",
  "Generated invoices": "Generated invoices",
  "Total invoiced": "Total invoiced",
  "Invoiced sources": "Invoiced sources",
  "Greek invoices": "Greek invoices",
  "Invoice documents": "Invoice documents",
  "All the invoices": "All the invoices",
  "Saved invoice snapshots ready for preview, download or removal.":
    "Saved invoice snapshots ready for preview, download or removal.",
  "Search invoices": "Search invoices",
  invoices: "invoices",
  Invoice: "Invoice",
  "Invoice preview": "Invoice preview",
  Source: "Source",
  "Document kind": "Document kind",
  "Sales invoice": "Sales invoice",
  "Retail receipt": "Retail receipt",
  "Service invoice": "Service invoice",
  "Vehicle sales invoice": "Vehicle sales invoice",
  "Rental invoice": "Rental invoice",
  "Customer sale": "Customer sale",
  "Repair order": "Repair order",
  "Vehicle sale": "Vehicle sale",
  "Vehicle rental": "Vehicle rental",
  "Loading invoices...": "Loading invoices...",
  "No invoices yet": "No invoices yet",
  "Send a sale, repair order, vehicle sale or rental for invoicing to generate the first invoice.":
    "Send a sale, repair order, vehicle sale or rental for invoicing to generate the first invoice.",
  "Select an invoice to preview": "Select an invoice to preview",
  "Preview invoice": "Preview invoice",
  "Download invoice": "Download invoice",
  "Remove invoice": "Remove invoice",
  "Couldn't download invoice": "Couldn't download invoice",
  "Failed to download invoice.": "Failed to download invoice.",
  "Invoice removed": "Invoice removed",
  "Couldn't remove invoice": "Couldn't remove invoice",
  "Failed to remove invoice.": "Failed to remove invoice.",
  "Invoice language updated": "Invoice language updated",
  "Couldn't update invoice language": "Couldn't update invoice language",
  "Failed to update invoice language.": "Failed to update invoice language.",
  "This removes the generated invoice snapshot. The source transaction stays unchanged.":
    "This removes the generated invoice snapshot. The source transaction stays unchanged.",
  "Send for invoicing": "Send for invoicing",
  "Confirm the invoice details before generating the saved invoice snapshot.":
    "Confirm the invoice details before generating the saved invoice snapshot.",
  "Confirm the sale details before generating the invoice.":
    "Confirm the sale details before generating the invoice.",
  "Confirm the rental return details before generating the invoice.":
    "Confirm the rental return details before generating the invoice.",
  "Invoice created": "Invoice created",
  "The invoice is ready for preview and download.":
    "The invoice is ready for preview and download.",
  "View invoice": "View invoice",
  "Create invoice": "Create invoice",
  "Create Invoice": "Create Invoice",
  "Creating...": "Creating...",
  "Couldn't create invoice": "Couldn't create invoice",
  "Failed to create invoice.": "Failed to create invoice.",
  "Issue date is required.": "Issue date is required.",
  "Invoice language": "Invoice language",
  "Issue date": "Issue date",
  "Due date": "Due date",
  "Invoice notes": "Invoice notes",
  "Sale not found": "Sale not found",
  "Repair order not found": "Repair order not found",
  "Rental Agreements": "Rental Agreements",
  "Add Vehicle": "Add Vehicle",
  "Edit Vehicle": "Edit Vehicle",
  "Add Repair Order": "Add Repair Order",
  "Edit Repair Order": "Edit Repair Order",
  "Add Appointment": "Add Appointment",
  "Edit Appointment": "Edit Appointment",
  "Add Listing": "Add Listing",
  "Edit Listing": "Edit Listing",
  "Add Rental": "Add Rental",
  "Edit Rental": "Edit Rental",
  VIN: "VIN",
  "License Plate": "License Plate",
  Make: "Make",
  Model: "Model",
  Year: "Year",
  Trim: "Trim",
  "Body Type": "Body Type",
  "Fuel Type": "Fuel Type",
  Transmission: "Transmission",
  "Engine Size (cc)": "Engine Size (cc)",
  "Engine Power (kW)": "Engine Power (kW)",
  "Drive Type": "Drive Type",
  Mileage: "Mileage",
  "First Registration": "First Registration",
  "Next Service Due": "Next Service Due",
  "Next Service Mileage": "Next Service Mileage",
  "MOT / KTEO Due": "MOT / KTEO Due",
  "Insurance Expiry": "Insurance Expiry",
  Ownership: "Ownership",
  "Customer-owned": "Customer-owned",
  "Dealer Stock": "Dealer Stock",
  "Customer Vehicles": "Customer Vehicles",
  "Active Repair Orders": "Active Repair Orders",
  "Upcoming This Week": "Upcoming This Week",
  "Open Appointments": "Open Appointments",
  "Listings Available": "Listings Available",
  "Active Rentals": "Active Rentals",
  "All Vehicles": "All Vehicles",
  "No vehicles yet": "No vehicles yet",
  "Add your first vehicle to start tracking service history.":
    "Add your first vehicle to start tracking service history.",
  "No repair orders yet": "No repair orders yet",
  "Open a repair order to track parts, labor and totals.":
    "Open a repair order to track parts, labor and totals.",
  "No appointments yet": "No appointments yet",
  "Schedule the first service slot for a vehicle.":
    "Schedule the first service slot for a vehicle.",
  "No sales listings yet": "No sales listings yet",
  "List a dealer-stock vehicle to track acquisition and selling price.":
    "List a dealer-stock vehicle to track acquisition and selling price.",
  "No rental agreements yet": "No rental agreements yet",
  "Create the first rental agreement for a fleet vehicle.":
    "Create the first rental agreement for a fleet vehicle.",
  "No invoicing records yet": "No invoicing records yet",
  "Add a sales listing or rental agreement to track vehicle revenue.":
    "Add a sales listing or rental agreement to track vehicle revenue.",
  Petrol: "Petrol",
  Diesel: "Diesel",
  Hybrid: "Hybrid",
  Electric: "Electric",
  LPG: "LPG",
  CNG: "CNG",
  Manual: "Manual",
  Automatic: "Automatic",
  CVT: "CVT",
  DCT: "DCT",
  Vehicle: "Vehicle",
  Estimate: "Estimate",
  "In Progress": "In Progress",
  "Awaiting Parts": "Awaiting Parts",
  Invoiced: "Invoiced",
  Scheduled: "Scheduled",
  "No Show": "No Show",
  Reserved: "Reserved",
  Overdue: "Overdue",
  Available: "Available",
  Sold: "Sold",
  Withdrawn: "Withdrawn",
  Diagnosis: "Diagnosis",
  "MOT / KTEO": "MOT / KTEO",
  "Tire Swap": "Tire Swap",
  Bodywork: "Bodywork",
  Complaint: "Complaint",
  Recommendation: "Recommendation",
  Technician: "Technician",
  "Select technician": "Select technician",
  "Bay / Lift": "Bay / Lift",
  "Start Time": "Start Time",
  "End Time": "End Time",
  "Convert to Repair Order": "Convert to Repair Order",
  "Complete & Invoice": "Complete & Invoice",
  "Mark Sold": "Mark Sold",
  "Close Rental": "Close Rental",
  "Asking Price": "Asking Price",
  "Minimum Price": "Minimum Price",
  "Acquisition Cost": "Acquisition Cost",
  "Acquisition Date": "Acquisition Date",
  "Acquisition Source": "Acquisition Source",
  "Trade-in": "Trade-in",
  Auction: "Auction",
  Private: "Private",
  Dealer: "Dealer",
  "Sold Price": "Sold Price",
  "Sold To": "Sold To",
  "Sold On": "Sold On",
  Pickup: "Pickup",
  "Pickup Time": "Pickup Time",
  "Expected Return": "Expected Return",
  "Actual Return": "Actual Return",
  "Pickup Mileage": "Pickup Mileage",
  "Return Mileage": "Return Mileage",
  "Daily Rate": "Daily Rate",
  Deposit: "Deposit",
  "Deposit Paid": "Deposit Paid",
  Refunded: "Refunded",
  "Pickup Location": "Pickup Location",
  "Return Location": "Return Location",
  "Damage Notes": "Damage Notes",
  "Parts & Labor": "Parts & Labor",
  "Add Line": "Add Line",
  Labor: "Labor",
  Part: "Part",
  Misc: "Misc",
  "VAT Amount": "VAT Amount",
  "Vehicle is required": "Vehicle is required",
  "Customer is required": "Customer is required",
  "VIN must be 17 characters (no I, O, or Q)":
    "VIN must be 17 characters (no I, O, or Q)",
  "Customer is required for customer-owned vehicles":
    "Customer is required for customer-owned vehicles",
  "Only dealer-stock vehicles can have sales listings":
    "Only dealer-stock vehicles can have sales listings",
  "Only rental-fleet vehicles can be rented":
    "Only rental-fleet vehicles can be rented",
  "Vehicle has open repair orders": "Vehicle has open repair orders",
  "Vehicle has upcoming appointments": "Vehicle has upcoming appointments",
  "Vehicle has an active rental agreement":
    "Vehicle has an active rental agreement",
  // Body types
  Hatchback: "Hatchback",
  Sedan: "Sedan",
  "Estate / Wagon": "Estate / Wagon",
  Coupe: "Coupe",
  Convertible: "Convertible",
  SUV: "SUV",
  Crossover: "Crossover",
  MPV: "MPV",
  Van: "Van",
  Minivan: "Minivan",
  Truck: "Truck",
  Bus: "Bus",
  Motorcycle: "Motorcycle",
  // Drive types
  "Front-wheel drive": "Front-wheel drive",
  "Rear-wheel drive": "Rear-wheel drive",
  "All-wheel drive": "All-wheel drive",
  "Four-wheel drive (4×4)": "Four-wheel drive (4×4)",
  // Vehicle dialog tabs
  Identity: "Identity",
  Specs: "Specs",
  "Service Intervals": "Service Intervals",
  Header: "Header",
  "Diagnosis & Notes": "Diagnosis & Notes",
  Totals: "Totals",
  Acquisition: "Acquisition",
  Schedule: "Schedule",
  Pickup_Return: "Pickup / Return",
  // Picker labels and helpers
  "Pick a vehicle": "Pick a vehicle",
  "Pick a customer": "Pick a customer",
  "Pick a service": "Pick a service",
  "Pick a part": "Pick a part",
  "Pick a make": "Pick a make",
  "Pick a model": "Pick a model",
  "No vehicles found": "No vehicles found",
  "No customers found": "No customers found",
  "No matches": "No matches",
  "Search vehicles": "Search vehicles",
  "Search customers": "Search customers",
  "Search services": "Search services",
  "Search parts": "Search parts",
  "Search makes": "Search makes",
  "Search models": "Search models",
  "Type a custom value": "Type a custom value",
  "Free text": "Free text",
  "Add custom...": "Add custom...",
  "Move to": "Move to",
  "Couldn't update": "Couldn't update",
  "No vehicles match your filters": "No vehicles match your filters",
  "No repair orders match your filters": "No repair orders match your filters",
  "No appointments match your filters": "No appointments match your filters",
  "No sales listings match your filters":
    "No sales listings match your filters",
  "No rental agreements match your filters":
    "No rental agreements match your filters",
  "Add your first repair order to track parts, labor and totals.":
    "Add your first repair order to track parts, labor and totals.",
  "Add your first appointment to schedule a service slot.":
    "Add your first appointment to schedule a service slot.",
  "Add your first sales listing to track acquisition and selling price.":
    "Add your first sales listing to track acquisition and selling price.",
  "Add your first rental agreement for a fleet vehicle.":
    "Add your first rental agreement for a fleet vehicle.",
  "Create your organization first to start tracking vehicles and service work.":
    "Create your organization first to start tracking vehicles and service work.",
  "Create your organization first to schedule appointments and configure potential sales.":
    "Create your organization first to schedule appointments and configure potential sales.",
  // Vehicle colors
  Black: "Black",
  White: "White",
  "Pearl White": "Pearl White",
  Silver: "Silver",
  "Light Grey": "Light Grey",
  Grey: "Grey",
  "Dark Grey": "Dark Grey",
  Anthracite: "Anthracite",
  Champagne: "Champagne",
  Beige: "Beige",
  Cream: "Cream",
  Gold: "Gold",
  Bronze: "Bronze",
  Brown: "Brown",
  Maroon: "Maroon",
  Red: "Red",
  "Dark Red": "Dark Red",
  Pink: "Pink",
  Orange: "Orange",
  Yellow: "Yellow",
  Lime: "Lime",
  "Light Green": "Light Green",
  Green: "Green",
  "Dark Green": "Dark Green",
  "British Racing Green": "British Racing Green",
  Turquoise: "Turquoise",
  "Light Blue": "Light Blue",
  Blue: "Blue",
  "Dark Blue": "Dark Blue",
  Navy: "Navy",
  Purple: "Purple",
  Magenta: "Magenta",
  // Mileage display
  "No mileage recorded yet": "No mileage recorded yet",
  km: "km",
  "Pick a make first": "Pick a make first",
  "17 characters": "17 characters",
} as const;

// Greek translation strings
const greekTranslations = {
  // ── Platform-wide i18n audit: strings that previously fell through to
  //    English because they had no Greek entry (t() returns the key as-is).
  "Scroll to the previous dialog": "Μετάβαση στο προηγούμενο παράθυρο διαλόγου",
  "Scroll to the next dialog": "Μετάβαση στο επόμενο παράθυρο διαλόγου",
  "No results found.": "Δεν βρέθηκαν αποτελέσματα.",
  "Unable to load data. Please try again.": "Αδυναμία φόρτωσης δεδομένων. Παρακαλώ δοκιμάστε ξανά.",
  "Dialog": "Παράθυρο διαλόγου",
  "Hide password": "Απόκρυψη κωδικού",
  "Show password": "Εμφάνιση κωδικού",
  "Loading": "Φόρτωση",
  "Can't find": "Δεν βρέθηκαν αποτελέσματα για",
  "Map Type": "Τύπος Χάρτη",
  "Layers": "Επίπεδα",
  "Select layers": "Επιλογή επιπέδων",
  "Zoom controls": "Χειριστήρια ζουμ",
  "Zoom in": "Μεγέθυνση",
  "Zoom out": "Σμίκρυνση",
  "Exit fullscreen": "Έξοδος από πλήρη οθόνη",
  "Enter fullscreen": "Προβολή σε πλήρη οθόνη",
  "Locating...": "Εντοπισμός...",
  "Stop tracking": "Διακοπή παρακολούθησης",
  "Track location": "Παρακολούθηση τοποθεσίας",
  "Stop location tracking": "Διακοπή παρακολούθησης τοποθεσίας",
  "Start location tracking": "Έναρξη παρακολούθησης τοποθεσίας",
  "Draw": "Σχεδίαση",
  "Edit shapes": "Επεξεργασία σχημάτων",
  "Remove shapes": "Αφαίρεση σχημάτων",
  "Drag handles or markers to edit.": "Σύρετε τις λαβές ή τους δείκτες για επεξεργασία.",
  "Click on a shape to remove.": "Κάντε κλικ σε ένα σχήμα για αφαίρεση.",
  "Undo": "Αναίρεση",
  "ABC-1234": "ΑΒΧ-1234",
  "Reverse camera": "Κάμερα οπισθοπορείας",
  "Lane assist": "Υποβοήθηση διατήρησης λωρίδας",
  "AADE": "ΑΑΔΕ",
  "AADE category code determines the final item type — this entry will be stored as": "Ο κωδικός κατηγορίας ΑΑΔΕ καθορίζει τον τελικό τύπο στοιχείου — αυτή η καταχώριση θα αποθηκευτεί ως",
  "Failed to load bundle items.": "Αποτυχία φόρτωσης στοιχείων πακέτου.",
  "Failed to add bundle item.": "Αποτυχία προσθήκης στοιχείου πακέτου.",
  "Failed to remove bundle item.": "Αποτυχία αφαίρεσης στοιχείου πακέτου.",
  "Search catalog items...": "Αναζήτηση στοιχείων καταλόγου...",
  "Child catalog item": "Θυγατρικό στοιχείο καταλόγου",
  "Select catalog item": "Επιλέξτε στοιχείο καταλόγου",
  "Quantity required": "Απαιτούμενη ποσότητα",
  "Add bundle item": "Προσθήκη στοιχείου πακέτου",
  "No bundle items yet": "Δεν υπάρχουν ακόμη στοιχεία πακέτου",
  "Add direct child catalog items to this bundle.": "Προσθέστε τα άμεσα θυγατρικά στοιχεία καταλόγου σε αυτό το πακέτο.",
  "Remove bundle item": "Αφαίρεση στοιχείου πακέτου",
  "Browse inventory items, or type to filter": "Περιηγηθείτε στα είδη αποθήκης ή πληκτρολογήστε για φιλτράρισμα",
  "No inventory items available. Add an inventory item first.": "Δεν υπάρχουν διαθέσιμα είδη αποθήκης. Προσθέστε πρώτα ένα είδος αποθήκης.",
  "Please review category details": "Παρακαλώ ελέγξτε τα στοιχεία κατηγορίας",
  "Showing local inventory data while sync retries.": "Εμφανίζονται τοπικά δεδομένα αποθήκης όσο γίνεται νέα προσπάθεια συγχρονισμού.",
  "Always show full cards": "Να εμφανίζονται πάντα πλήρεις κάρτες",
  "Turn off to keep cards compact until you open more details.": "Απενεργοποιήστε το για να παραμένουν οι κάρτες συμπαγείς μέχρι να εμφανίσετε περισσότερες πληροφορίες.",
  "Hide more info": "Απόκρυψη περισσότερων πληροφοριών",
  "Show more info": "Εμφάνιση περισσότερων πληροφοριών",
  "appointments": "ραντεβού",
  "Add products or services first, then make them available for appointments.": "Προσθέστε πρώτα προϊόντα ή υπηρεσίες και μετά κάντε τα διαθέσιμα στα ραντεβού.",
  "This booking will be permanently deleted.": "Η κράτηση θα διαγραφεί οριστικά.",
  "Request sent": "Το αίτημα στάλθηκε",
  "Sales will follow up by email.": "Το τμήμα πωλήσεων θα επικοινωνήσει μαζί σας με email.",
  "Seats and organizations must be numbers.": "Οι θέσεις και οι οργανισμοί πρέπει να είναι αριθμοί.",
  "Tell us what you need for an Enterprise plan.": "Πείτε μας τι χρειάζεστε για ένα πλάνο Enterprise.",
  "Organizations": "Οργανισμοί",
  "Send request": "Αποστολή αιτήματος",
  "Set the public page's language order, currency and scheduling timezone.": "Ορίστε τη σειρά γλωσσών, το νόμισμα και τη ζώνη ώρας προγραμματισμού για τη δημόσια σελίδα.",
  "LM Korvin is a business management platform for managing operations, customers, inventory, suppliers, and financial reporting in one workspace.": "Το LM Korvin είναι μια πλατφόρμα επιχειρηματικής διαχείρισης για λειτουργίες, πελάτες, αποθήκη, προμηθευτές και οικονομικές αναφορές, όλα σε έναν χώρο εργασίας.",
  "m": "λ",
  "h": "ώ",
  "Couldn't save": "Δεν ήταν δυνατή η αποθήκευση",
  "Collapse recurring expenses": "Σύμπτυξη επαναλαμβανόμενων εξόδων",
  "Expand recurring expenses": "Ανάπτυξη επαναλαμβανόμενων εξόδων",
  "Failed to regenerate backup codes": "Αποτυχία αναδημιουργίας κωδικών εφεδρείας",
  "Failed to load credentials": "Αποτυχία φόρτωσης διαπιστευτηρίων",
  "Airbnb credential not found": "Το διαπιστευτήριο Airbnb δεν βρέθηκε",
  "No sales recorded in this quarter.": "Δεν έχουν καταγραφεί πωλήσεις για αυτό το τρίμηνο.",
  "Please review integration details": "Παρακαλώ ελέγξτε τα στοιχεία ενσωμάτωσης",
  "Manage booking data, platform sync and accommodation operations.": "Διαχείριση δεδομένων κρατήσεων, συγχρονισμού πλατφορμών και λειτουργιών καταλυμάτων.",
  "Create your organization first to unlock inventory items, categories and stock movement tracking.": "Δημιουργήστε πρώτα τον οργανισμό σας για να ξεκλειδώσετε είδη αποθήκης, κατηγορίες και παρακολούθηση κινήσεων αποθέματος.",
  "Drag to resize this column. Double-click to auto-fit.": "Σύρετε για αλλαγή μεγέθους αυτής της στήλης. Διπλό κλικ για αυτόματη προσαρμογή.",
  "Drag to resize this row. Double-click to auto-fit.": "Σύρετε για αλλαγή μεγέθους αυτής της γραμμής. Διπλό κλικ για αυτόματη προσαρμογή.",
  "Drag any divider line to resize a column or row. Double-click a divider to auto-fit that column or row.": "Σύρετε οποιοδήποτε διαχωριστικό για να αλλάξετε το μέγεθος μιας στήλης ή γραμμής. Διπλό κλικ σε ένα διαχωριστικό για αυτόματη προσαρμογή της συγκεκριμένης στήλης ή γραμμής.",
  "Reset calendar layout": "Επαναφορά διάταξης ημερολογίου",
  "Reset layout": "Επαναφορά διάταξης",
  "quotes": "προσφορές",
  "Supplied products": "Προϊόντα που προμηθεύει",
  "No linked products yet": "Δεν υπάρχουν συνδεδεμένα προϊόντα ακόμα",
  "Products linked to this supplier appear here.": "Τα προϊόντα που συνδέονται με αυτόν τον προμηθευτή εμφανίζονται εδώ.",
  "No supplier SKU": "Χωρίς SKU προμηθευτή",
  "Revenue per transaction date": "Έσοδα ανά ημερομηνία συναλλαγής",
  "Vehicle not found": "Το όχημα δεν βρέθηκε",
  "This vehicle may have been deleted.": "Αυτό το όχημα μπορεί να έχει διαγραφεί.",
  "Back to Vehicles": "Επιστροφή στα Οχήματα",
  "Showing local personnel data while sync retries.": "Εμφανίζονται τοπικά δεδομένα προσωπικού όσο επαναλαμβάνεται ο συγχρονισμός.",
  "Repair Order": "Εντολή Επισκευής",
  "Opened": "Ημερομηνία Ανοίγματος",
  "Create your organization first to manage suppliers, purchase orders and receiving workflows.": "Δημιουργήστε πρώτα τον οργανισμό σας για να διαχειρίζεστε προμηθευτές, παραγγελίες και ροές παραλαβής.",
  "Showing local supplier data while sync retries.": "Εμφανίζονται τοπικά δεδομένα προμηθευτών όσο επαναλαμβάνεται ο συγχρονισμός.",
  "Showing local customer data while sync retries.": "Εμφανίζονται τοπικά δεδομένα πελατών όσο επαναλαμβάνεται ο συγχρονισμός.",
  "The active organization changed. Refresh and try again.": "Ο ενεργός οργανισμός άλλαξε. Ανανεώστε τη σελίδα και δοκιμάστε ξανά.",
  "This file isn't a valid LM Korvin backup (.lmkorvin)": "Αυτό το αρχείο δεν είναι έγκυρο αντίγραφο ασφαλείας LM Korvin (.lmkorvin)",
  "Wrong password, or the backup file is corrupted": "Λάθος κωδικός ή το αρχείο αντιγράφου είναι κατεστραμμένο",
  "A password is required to export": "Απαιτείται κωδικός για την εξαγωγή",
  "Couldn't read the backup after decryption": "Δεν ήταν δυνατή η ανάγνωση του αντιγράφου μετά την αποκρυπτογράφηση",
  "This backup was created by an older, incompatible version and can't be imported": "Αυτό το αντίγραφο δημιουργήθηκε από παλαιότερη, μη συμβατή έκδοση και δεν μπορεί να εισαχθεί",
  "Failed to analyze backup": "Αποτυχία ανάλυσης αντιγράφου",
  "Failed to import backup": "Αποτυχία εισαγωγής αντιγράφου",
  "Upload failed": "Η μεταφόρτωση απέτυχε",
  "Request failed": "Το αίτημα απέτυχε",
  "B.R.O. is unavailable.": "Ο B.R.O. δεν είναι διαθέσιμος.",
  "This link is no longer available": "Αυτός ο σύνδεσμος δεν είναι πλέον διαθέσιμος",
  "Authentication is unavailable": "Η ταυτοποίηση δεν είναι διαθέσιμη",
  "The service is temporarily unavailable. Please try again later.": "Η υπηρεσία είναι προσωρινά μη διαθέσιμη. Παρακαλώ δοκιμάστε ξανά αργότερα.",
  "Changes cannot be saved while offline.": "Οι αλλαγές δεν μπορούν να αποθηκευτούν εκτός σύνδεσης.",
  "Request was cancelled because its session context changed.": "Το αίτημα ακυρώθηκε επειδή άλλαξε το πλαίσιο της συνεδρίας.",
  "Network request failed": "Το αίτημα δικτύου απέτυχε",
  "The active organization changed while this request was running.": "Ο ενεργός οργανισμός άλλαξε κατά την εκτέλεση αυτού του αιτήματος.",
  "Session expired": "Η συνεδρία έληξε",
  "The server is taking too long to respond. Please try again.": "Ο διακομιστής αργεί πολύ να απαντήσει. Παρακαλώ δοκιμάστε ξανά.",
  "Network connection lost. Please check your internet connection and try again.": "Η σύνδεση δικτύου χάθηκε. Παρακαλώ ελέγξτε τη σύνδεσή σας στο διαδίκτυο και δοκιμάστε ξανά.",
  "Failed to update profile": "Αποτυχία ενημέρωσης προφίλ",
  "Failed to update avatar": "Αποτυχία ενημέρωσης φωτογραφίας προφίλ",
  "Failed to update preferences": "Αποτυχία ενημέρωσης προτιμήσεων",
  "Failed to change password": "Αποτυχία αλλαγής κωδικού",
  "Failed to activate organization": "Αποτυχία ενεργοποίησης οργανισμού",
  "Preference sync is unavailable": "Ο συγχρονισμός προτιμήσεων δεν είναι διαθέσιμος",
  "Please select a valid currency": "Παρακαλώ επιλέξτε έγκυρο νόμισμα",
  "Currency must not exceed 10 characters": "Το νόμισμα δεν πρέπει να υπερβαίνει τους 10 χαρακτήρες",
  "Invalid theme": "Μη έγκυρο θέμα",
  "Invalid language": "Μη έγκυρη γλώσσα",
  "Invalid border radius": "Μη έγκυρη στρογγυλότητα γωνιών",
  "Invalid payment method": "Μη έγκυρη μέθοδος πληρωμής",
  "Invalid booking platform": "Μη έγκυρη πλατφόρμα κράτησης",
  "Invalid booking status": "Μη έγκυρη κατάσταση κράτησης",
  "Invalid item status": "Μη έγκυρη κατάσταση είδους",
  "Invalid supplier type": "Μη έγκυρος τύπος προμηθευτή",
  "Invalid supplier payment method": "Μη έγκυρη μέθοδος πληρωμής προμηθευτή",
  "Invalid supplier payment terms": "Μη έγκυροι όροι πληρωμής προμηθευτή",
  "Invalid stock movement type": "Μη έγκυρος τύπος κίνησης αποθέματος",
  "Invalid platform": "Μη έγκυρη πλατφόρμα",
  "Invalid Gmail sync interval": "Μη έγκυρο διάστημα συγχρονισμού Gmail",
  "POS amount cannot be negative": "Το ποσό POS δεν μπορεί να είναι αρνητικό",
  "Total amount cannot be negative": "Το συνολικό ποσό δεν μπορεί να είναι αρνητικό",
  "Register amount cannot be negative": "Το ποσό ταμείου δεν μπορεί να είναι αρνητικό",
  "Invalid customer type": "Μη έγκυρος τύπος πελάτη",
  "Company name must not exceed 200 characters": "Η επωνυμία εταιρείας δεν πρέπει να υπερβαίνει τους 200 χαρακτήρες",
  "Tax office must not exceed 100 characters": "Η Δ.Ο.Υ. δεν πρέπει να υπερβαίνει τους 100 χαρακτήρες",
  "Address must not exceed 255 characters": "Η διεύθυνση δεν πρέπει να υπερβαίνει τους 255 χαρακτήρες",
  "City must not exceed 100 characters": "Η πόλη δεν πρέπει να υπερβαίνει τους 100 χαρακτήρες",
  "Postal code must not exceed 20 characters": "Ο ταχυδρομικός κώδικας δεν πρέπει να υπερβαίνει τους 20 χαρακτήρες",
  "Invalid contact method": "Μη έγκυρος τρόπος επικοινωνίας",
  "Guest name is required": "Το όνομα επισκέπτη είναι υποχρεωτικό",
  "Check-out date must be after check-in date": "Η ημερομηνία αναχώρησης πρέπει να είναι μετά την ημερομηνία άφιξης",
  "Invalid sync timestamp": "Μη έγκυρη χρονοσήμανση συγχρονισμού",
  "Category name is required": "Το όνομα κατηγορίας είναι υποχρεωτικό",
  "Category name must not exceed 100 characters": "Το όνομα κατηγορίας δεν πρέπει να υπερβαίνει τους 100 χαρακτήρες",
  "Description must not exceed 500 characters": "Η περιγραφή δεν πρέπει να υπερβαίνει τους 500 χαρακτήρες",
  "Parent category is invalid": "Η γονική κατηγορία δεν είναι έγκυρη",
  "Sort order must be a whole number": "Η σειρά ταξινόμησης πρέπει να είναι ακέραιος αριθμός",
  "Sort order cannot be negative": "Η σειρά ταξινόμησης δεν μπορεί να είναι αρνητική",
  "Sort order is too large": "Η σειρά ταξινόμησης είναι πολύ μεγάλη",
  "Order is required": "Η παραγγελία είναι υποχρεωτική",
  "Discount cannot exceed line total": "Η έκπτωση δεν μπορεί να υπερβαίνει το σύνολο γραμμής",
  "Category code is required": "Ο κωδικός κατηγορίας είναι υποχρεωτικός",
  "Category code must not exceed 50 characters": "Ο κωδικός κατηγορίας δεν πρέπει να υπερβαίνει τους 50 χαρακτήρες",
  "Category label is required": "Η περιγραφή κατηγορίας είναι υποχρεωτική",
  "Category label must not exceed 255 characters": "Η περιγραφή κατηγορίας δεν πρέπει να υπερβαίνει τους 255 χαρακτήρες",
  "Template name is required": "Το όνομα προτύπου είναι υποχρεωτικό",
  "Template name must not exceed 255 characters": "Το όνομα προτύπου δεν πρέπει να υπερβαίνει τους 255 χαρακτήρες",
  "Template description must not exceed 1000 characters": "Η περιγραφή προτύπου δεν πρέπει να υπερβαίνει τους 1000 χαρακτήρες",
  "Amount is required": "Το ποσό είναι υποχρεωτικό",
  "Amount cannot be negative": "Το ποσό δεν μπορεί να είναι αρνητικό",
  "Total sales must equal cash sales plus card sales": "Οι συνολικές πωλήσεις πρέπει να ισούνται με το άθροισμα των πωλήσεων μετρητών και κάρτας",
  "Quantity too large": "Η ποσότητα είναι πολύ μεγάλη",
  "Item is required": "Το είδος είναι υποχρεωτικό",
  "Quantity too small": "Η ποσότητα είναι πολύ μικρή",
  "Unit cost cannot be negative": "Το κόστος μονάδας δεν μπορεί να είναι αρνητικό",
  "Product is required": "Το προϊόν είναι υποχρεωτικό",
  "Inventory item is required": "Το είδος αποθέματος είναι υποχρεωτικό",
  "Quantity must be greater than 0": "Η ποσότητα πρέπει να είναι μεγαλύτερη από 0",
  "Unit cost too large": "Το κόστος μονάδας είναι πολύ μεγάλο",
  "Waste % cannot be negative": "Η φύρα % δεν μπορεί να είναι αρνητική",
  "Waste % cannot exceed 100": "Η φύρα % δεν μπορεί να υπερβαίνει το 100",
  "Company name must be at least 2 characters": "Η επωνυμία εταιρείας πρέπει να έχει τουλάχιστον 2 χαρακτήρες",
  "At least one preference must be provided": "Πρέπει να δοθεί τουλάχιστον μία προτίμηση",
  "First name is required": "Το όνομα είναι υποχρεωτικό",
  "First name must not exceed 100 characters": "Το όνομα δεν πρέπει να υπερβαίνει τους 100 χαρακτήρες",
  "Last name is required": "Το επώνυμο είναι υποχρεωτικό",
  "Last name must not exceed 100 characters": "Το επώνυμο δεν πρέπει να υπερβαίνει τους 100 χαρακτήρες",
  "All password fields are required": "Όλα τα πεδία κωδικού είναι υποχρεωτικά",
  "Password too long": "Ο κωδικός είναι πολύ μεγάλος",
  "Integration name is required": "Το όνομα ενσωμάτωσης είναι υποχρεωτικό",
  "Integration name must not exceed 200 characters": "Το όνομα ενσωμάτωσης δεν πρέπει να υπερβαίνει τους 200 χαρακτήρες",
  "API key is too long": "Το κλειδί API είναι πολύ μεγάλο",
  "API secret is too long": "Το μυστικό API είναι πολύ μεγάλο",
  "API endpoint must not exceed 2000 characters": "Το τελικό σημείο API δεν πρέπει να υπερβαίνει τους 2000 χαρακτήρες",
  "Invalid API endpoint URL": "Μη έγκυρο URL τελικού σημείου API",
  "Property ID must not exceed 100 characters": "Το ID ακινήτου δεν πρέπει να υπερβαίνει τους 100 χαρακτήρες",
  "Hotel or property ID must not exceed 100 characters": "Το ID ξενοδοχείου ή ακινήτου δεν πρέπει να υπερβαίνει τους 100 χαρακτήρες",
  "Invalid iCal feed URL": "Μη έγκυρο URL τροφοδοσίας iCal",
  "Sync frequency must be a whole number": "Η συχνότητα συγχρονισμού πρέπει να είναι ακέραιος αριθμός",
  "Sync frequency must be at least 1 hour": "Η συχνότητα συγχρονισμού πρέπει να είναι τουλάχιστον 1 ώρα",
  "Sync frequency must not exceed 168 hours": "Η συχνότητα συγχρονισμού δεν πρέπει να υπερβαίνει τις 168 ώρες",
  "Sync lookback must be a whole number": "Το εύρος αναδρομικού συγχρονισμού πρέπει να είναι ακέραιος αριθμός",
  "Sync lookback cannot be negative": "Το εύρος αναδρομικού συγχρονισμού δεν μπορεί να είναι αρνητικό",
  "Sync lookback is too large": "Το εύρος αναδρομικού συγχρονισμού είναι πολύ μεγάλο",
  "Sync lookahead must be a whole number": "Το εύρος μελλοντικού συγχρονισμού πρέπει να είναι ακέραιος αριθμός",
  "Sync lookahead cannot be negative": "Το εύρος μελλοντικού συγχρονισμού δεν μπορεί να είναι αρνητικό",
  "Sync lookahead is too large": "Το εύρος μελλοντικού συγχρονισμού είναι πολύ μεγάλο",
  "VIN must be 17 characters": "Ο VIN πρέπει να είναι 17 χαρακτήρες",
  "License plate must not exceed 15 characters": "Η πινακίδα δεν πρέπει να υπερβαίνει τους 15 χαρακτήρες",
  "Invalid ownership type": "Μη έγκυρος τύπος κυριότητας",
  "Make is required": "Η μάρκα είναι υποχρεωτική",
  "Model is required": "Το μοντέλο είναι υποχρεωτικό",
  "Year must be a whole number": "Το έτος πρέπει να είναι ακέραιος αριθμός",
  "Year must be 1900 or later": "Το έτος πρέπει να είναι από το 1900 και μετά",
  "Year is too far in the future": "Το έτος είναι πολύ μακριά στο μέλλον",
  "Invalid fuel type": "Μη έγκυρος τύπος καυσίμου",
  "Invalid transmission": "Μη έγκυρο κιβώτιο",
  "Engine size cannot be negative": "Ο κυβισμός δεν μπορεί να είναι αρνητικός",
  "Engine size is too large": "Ο κυβισμός είναι πολύ μεγάλος",
  "Engine power cannot be negative": "Η ισχύς δεν μπορεί να είναι αρνητική",
  "Engine power is too large": "Η ισχύς είναι πολύ μεγάλη",
  "Mileage cannot be negative": "Τα χιλιόμετρα δεν μπορούν να είναι αρνητικά",
  "Mileage is too large": "Τα χιλιόμετρα είναι πάρα πολλά",
  "Quantity is required": "Η ποσότητα είναι υποχρεωτική",
  "Quantity is too large": "Η ποσότητα είναι πολύ μεγάλη",
  "Unit price is required": "Η τιμή μονάδας είναι υποχρεωτική",
  "Unit price cannot be negative": "Η τιμή μονάδας δεν μπορεί να είναι αρνητική",
  "Unit price is too large": "Η τιμή μονάδας είναι πολύ μεγάλη",
  "Discount cannot be negative": "Η έκπτωση δεν μπορεί να είναι αρνητική",
  "Discount is too large": "Η έκπτωση είναι πολύ μεγάλη",
  "Labor lines need a service or description": "Οι γραμμές εργατικών χρειάζονται υπηρεσία ή περιγραφή",
  "Part lines need an inventory item or description": "Οι γραμμές ανταλλακτικών χρειάζονται είδος αποθέματος ή περιγραφή",
  "Start time is required": "Η ώρα έναρξης είναι υποχρεωτική",
  "Invalid date/time": "Μη έγκυρη ημερομηνία/ώρα",
  "Invalid appointment type": "Μη έγκυρος τύπος ραντεβού",
  "Cost cannot be negative": "Το κόστος δεν μπορεί να είναι αρνητικό",
  "Cost is too large": "Το κόστος είναι πολύ μεγάλο",
  "Invalid acquisition source": "Μη έγκυρη πηγή απόκτησης",
  "Price cannot be negative": "Η τιμή δεν μπορεί να είναι αρνητική",
  "Price is too large": "Η τιμή είναι πολύ μεγάλη",
  "Invalid listing status": "Μη έγκυρη κατάσταση αγγελίας",
  "Sold price is required": "Η τιμή πώλησης είναι υποχρεωτική",
  "Sold price cannot be negative": "Η τιμή πώλησης δεν μπορεί να είναι αρνητική",
  "Sold price is too large": "Η τιμή πώλησης είναι πολύ μεγάλη",
  "Pickup time is required": "Η ώρα παραλαβής είναι υποχρεωτική",
  "Expected return time is required": "Η αναμενόμενη ώρα επιστροφής είναι υποχρεωτική",
  "Daily rate is required": "Η ημερήσια χρέωση είναι υποχρεωτική",
  "Daily rate cannot be negative": "Η ημερήσια χρέωση δεν μπορεί να είναι αρνητική",
  "Daily rate is too large": "Η ημερήσια χρέωση είναι πολύ μεγάλη",
  "Deposit cannot be negative": "Η εγγύηση δεν μπορεί να είναι αρνητική",
  "Deposit is too large": "Η εγγύηση είναι πολύ μεγάλη",
  "Invalid payment status": "Μη έγκυρη κατάσταση πληρωμής",
  "Invalid agreement status": "Μη έγκυρη κατάσταση συμφωνίας",
  "Expected return must be after pickup": "Η αναμενόμενη επιστροφή πρέπει να είναι μετά την παραλαβή",
  "Return time is required": "Η ώρα επιστροφής είναι υποχρεωτική",
  "Amount is too large": "Το ποσό είναι πολύ μεγάλο",
  "Official title is required": "Ο επίσημος τίτλος είναι υποχρεωτικός",
  "Official title must come from ESCO": "Ο επίσημος τίτλος πρέπει να προέρχεται από το ESCO",
  "ESCO code is required": "Ο κωδικός ESCO είναι υποχρεωτικός",
  "ISCO-08 code is required": "Ο κωδικός ISCO-08 είναι υποχρεωτικός",
  "Invalid start date": "Μη έγκυρη ημερομηνία έναρξης",
  "Invalid end date": "Μη έγκυρη ημερομηνία λήξης",
  "Invalid email": "Μη έγκυρο email",
  "End date must be after start date": "Η ημερομηνία λήξης πρέπει να είναι μετά την ημερομηνία έναρξης",
  "Title must not exceed 200 characters": "Ο τίτλος δεν πρέπει να υπερβαίνει τους 200 χαρακτήρες",
  "Description must not exceed 2000 characters": "Η περιγραφή δεν πρέπει να υπερβαίνει τους 2000 χαρακτήρες",
  "catalog product/service": "προϊόν/υπηρεσία καταλόγου",
  "linked vehicle": "συνδεδεμένο όχημα",
  "lot register entry": "εγγραφή μητρώου παρτίδων",
  "myDATA-submitted booking": "κράτηση που υποβλήθηκε στο myDATA",
  "personnel record": "εγγραφή προσωπικού",
  "price list tier": "κλίμακα τιμοκαταλόγου",
  "register closure": "κλείσιμο ταμείου",
  "serial register entry": "εγγραφή μητρώου σειριακών",
  "stock count": "καταμέτρηση αποθέματος",
  "catalog item": "στοιχείο καταλόγου",
  "Light theme": "Φωτεινό θέμα",
  "Dark theme": "Σκοτεινό θέμα",
  "Invalid credentials": "Μη έγκυρα στοιχεία σύνδεσης",
  "Bundle component": "Συστατικό πακέτου",
  "Calendar event": "Γεγονός ημερολογίου",
  "Client registry entry": "Εγγραφή πελατολογίου",
  "Lead activity": "Δραστηριότητα ευκαιρίας",
  "Product component": "Συστατικό προϊόντος",
  "Supplier link": "Σύνδεση προμηθευτή",
  "Recurring expense": "Επαναλαμβανόμενο έξοδο",
  "Search...": "Αναζήτηση...",
  "Failed to delete": "Αποτυχία διαγραφής",
  "Listed": "Ημερομηνία Αγγελίας",
  "Select a currency": "Επιλέξτε νόμισμα",
  "Search currency": "Αναζήτηση νομίσματος",
  "No currency found": "Δεν βρέθηκε νόμισμα",
  "Edit the selected address manually": "Επεξεργαστείτε χειροκίνητα την επιλεγμένη διεύθυνση",
  "Rows": "Γραμμές",
  "Close notifications": "Κλείσιμο ειδοποιήσεων",
  "Try again": "Δοκιμάστε ξανά",
  "Features (one per line)": "Χαρακτηριστικά (ένα ανά γραμμή)",
  "Delete Vehicle": "Διαγραφή Οχήματος",
  "Delete Listing": "Διαγραφή Αγγελίας",
  "Delete Repair Order": "Διαγραφή Εντολής Επισκευής",
  "Converted to Repair Order": "Μετατράπηκε σε Εντολή Επισκευής",
  "Delete Rental": "Διαγραφή Ενοικίασης",
  "No passkeys registered. Add a passkey to enable passwordless sign-in with your fingerprint, face, or security key.": "Δεν έχουν καταχωρηθεί passkeys. Προσθέστε ένα passkey για να ενεργοποιήσετε τη σύνδεση χωρίς κωδικό με το δακτυλικό σας αποτύπωμα, το πρόσωπό σας ή ένα κλειδί ασφαλείας.",
  "Register a new passkey using your device's biometrics or a security key.": "Καταχωρήστε ένα νέο passkey χρησιμοποιώντας τα βιομετρικά της συσκευής σας ή ένα κλειδί ασφαλείας.",
  "Try adjusting your search or filters to broaden the results.": "Δοκιμάστε να προσαρμόσετε την αναζήτηση ή τα φίλτρα σας για να διευρύνετε τα αποτελέσματα.",
  "The template library is still empty for this organization.": "Η βιβλιοθήκη προτύπων είναι ακόμη κενή για αυτόν τον οργανισμό.",
  "Add your first manual item or pull in a template to start building the store catalog.": "Προσθέστε το πρώτο σας χειροκίνητο στοιχείο ή ένα πρότυπο από τη βιβλιοθήκη για να αρχίσετε να δημιουργείτε τον κατάλογο καταστήματος.",
  "Create your organization first to unlock the template library and your store catalog.": "Δημιουργήστε πρώτα τον οργανισμό σας για να ξεκλειδώσετε τη βιβλιοθήκη προτύπων και τον κατάλογο καταστήματός σας.",
  "Showing local catalog data while sync retries.": "Εμφανίζονται τοπικά δεδομένα καταλόγου όσο γίνεται νέα προσπάθεια συγχρονισμού.",
  "Please review organization details": "Παρακαλώ ελέγξτε τα στοιχεία οργανισμού",
  "Financial settings updated": "Οι οικονομικές ρυθμίσεις ενημερώθηκαν",
  "This will permanently remove the user from the organization. This action cannot be undone.": "Αυτό θα αφαιρέσει οριστικά τον χρήστη από τον οργανισμό. Αυτή η ενέργεια δεν μπορεί να αναιρεθεί.",
  "Removing": "Αφαίρεση",
  "Updating your subscription and credit balance…": "Ενημέρωση της συνδρομής σας και του υπολοίπου credits…",
  "credits remaining": "credits που απομένουν",
  "Create your organization first to unlock dashboard metrics, live totals and business reporting.": "Δημιουργήστε πρώτα τον οργανισμό σας για να ξεκλειδώσετε τις μετρήσεις του Πίνακα Ελέγχου, τα σύνολα σε πραγματικό χρόνο και τις επιχειρηματικές αναφορές.",
  "Your account was created, but we could not finish signing you in. Please log in to continue.": "Ο λογαριασμός σας δημιουργήθηκε, αλλά δεν μπορέσαμε να ολοκληρώσουμε τη σύνδεσή σας. Παρακαλώ συνδεθείτε για να συνεχίσετε.",

  // Account Settings — the section/row redesign (see ui/settings-panel.tsx).
  // Row descriptions are new copy, so they need their own Greek entries;
  // without them t() falls through to the English key.
  // Bare verb for a settings-row button, matching Enable / Disable /
  // Regenerate / Unlink — the row title supplies the object.
  Change: "Αλλαγή",
  // Register-closures compact columns: each metric pairs the declared amount
  // with its expected/opening counterpart, so headers stay one short word.
  "Total (Z)": "Σύνολο (Ζ)",
  "Card/Bank": "Κάρτα/Τράπεζα",
  Register: "Ταμείο",
  Opening: "Άνοιγμα",
  // Register-closures period filter — full labels ("Last 30 days" already
  // exists further down).
  "Last 7 days": "Τελευταίες 7 ημέρες",
  "Last 3 months": "Τελευταίοι 3 μήνες",
  "Last 6 months": "Τελευταίοι 6 μήνες",
  "Last year": "Τελευταίο έτος",
  // Server 409 for the per-location daily closure rule (surfaced verbatim
  // through t(message) in the closure dialog's error toast).
  "A register closure already exists for this date and location":
    "Υπάρχει ήδη κλείσιμο ταμείου για αυτή την ημερομηνία και τοποθεσία",
  // Organization Settings — row descriptions added by the section redesign.
  // These were already untranslated before the redesign, but the section
  // format promotes them to visible headers, so they can't stay English.
  "Financial Settings": "Οικονομικές Ρυθμίσεις",
  "Set the base amount and default currency used across the application":
    "Ορίστε το βασικό ποσό και το προεπιλεγμένο νόμισμα που χρησιμοποιούνται σε όλη την εφαρμογή",
  "Organization Currency": "Νόμισμα Οργανισμού",
  "Choose the default currency for new records and general money displays":
    "Επιλέξτε το προεπιλεγμένο νόμισμα για νέες εγγραφές και τις γενικές εμφανίσεις ποσών",
  "Application Information": "Πληροφορίες Εφαρμογής",
  // Shorter than "Save payment settings"/"Save organization details" so the
  // Greek fits the fixed 15rem settings-action button.
  "Save details": "Αποθήκευση στοιχείων",
  "Save account": "Αποθήκευση λογαριασμού",
  // Business Details row descriptions.
  "The legal name your business trades under.":
    "Η νόμιμη επωνυμία με την οποία δραστηριοποιείται η επιχείρησή σας.",
  "Printed on every invoice and receipt.":
    "Εκτυπώνεται σε κάθε τιμολόγιο και απόδειξη.",
  "Your business registry number.": "Ο αριθμός μητρώου της επιχείρησής σας.",
  "The chamber your registration is filed with.":
    "Το επιμελητήριο στο οποίο είναι καταχωρισμένη η εγγραφή σας.",
  "The registered activity description for your business.":
    "Η καταχωρισμένη περιγραφή δραστηριότητας της επιχείρησής σας.",
  "Where the business is registered.":
    "Η έδρα στην οποία είναι καταχωρισμένη η επιχείρηση.",
  "Your bank's SWIFT code, for transfers from abroad.":
    "Ο κωδικός SWIFT της τράπεζάς σας, για εμβάσματα από το εξωτερικό.",
  "Leave empty to disable approvals.":
    "Αφήστε το κενό για να απενεργοποιήσετε τις εγκρίσεις.",
  "The account the payment QR points at.":
    "Ο λογαριασμός στον οποίο παραπέμπει το QR πληρωμής.",
  "Sandbox until ΑΑΔΕ approves the channel for live use.":
    "Δοκιμαστικό περιβάλλον έως ότου η ΑΑΔΕ εγκρίνει το κανάλι για παραγωγική χρήση.",
  "Shown next to your name across the workspace.":
    "Εμφανίζεται δίπλα στο όνομά σας σε όλο τον χώρο εργασίας.",
  "Used to sign in. It can't be changed here.":
    "Χρησιμοποιείται για τη σύνδεση. Δεν αλλάζει από εδώ.",
  "Select Edit Profile to change your name.":
    "Επιλέξτε Επεξεργασία Προφίλ για να αλλάξετε το όνομά σας.",
  "Shown with your first name on records you create.":
    "Εμφανίζεται μαζί με το όνομά σας στις εγγραφές που δημιουργείτε.",
  "Change the password used to sign in to this account.":
    "Αλλάξτε τον κωδικό πρόσβασης που χρησιμοποιείτε για σύνδεση σε αυτόν τον λογαριασμό.",
  "Confirm it's you before setting a new one.":
    "Επιβεβαιώστε την ταυτότητά σας πριν ορίσετε νέον.",
  "Must meet every requirement listed below.":
    "Πρέπει να πληροί όλες τις παρακάτω απαιτήσεις.",
  "Both entries have to match exactly.":
    "Οι δύο καταχωρίσεις πρέπει να ταυτίζονται απόλυτα.",
  Requirements: "Απαιτήσεις",
  "All of these must be met before you can save.":
    "Πρέπει να πληρούνται όλες πριν την αποθήκευση.",
  "While the master key is held": "Όσο κρατάτε το βασικό πλήκτρο",
  "These assignments are fixed.": "Οι αντιστοιχίσεις αυτές είναι σταθερές.",
  "The build currently running in this browser.":
    "Η έκδοση που εκτελείται αυτή τη στιγμή σε αυτό το πρόγραμμα περιήγησης.",

  // Layout/Navigation
  "Daily Till": "LM Korvin",
  Dashboard: "Πίνακας Ελέγχου",
  Bills: "Λογαριασμοί",
  "Store Data": "Δεδομένα Καταστήματος",
  Settings: "Ρυθμίσεις",
  "Manage your business efficiently":
    "Διαχειρίστε την επιχείρησή σας αποτελεσματικά",
  "Dark mode": "Σκοτεινή λειτουργία",
  "Light mode": "Φωτεινή λειτουργία",
  "System theme": "Σύστημα",

  // Authentication
  Login: "Σύνδεση",
  Logout: "Αποσύνδεση",
  Username: "Όνομα χρήστη",
  "Username or Email": "Όνομα χρήστη ή Email",
  Email: "Ηλεκτρονικό ταχυδρομείο",
  "Enter your username": "Εισάγετε το όνομα χρήστη σας",
  "Enter your username or email": "Εισάγετε το όνομα χρήστη ή email σας",
  "Enter your password": "Εισάγετε τον κωδικό πρόσβασης σας",
  "Remember me for 24 hours": "Θυμηθείτε με για 24 ώρες",
  "Logging in...": "Σύνδεση...",
  "Login successful": "Η σύνδεση ήταν επιτυχής",
  "Welcome back!": "Καλώς ήρθατε πίσω!",
  "Invalid username or password": "Άκυρο όνομα χρήστη ή κωδικός",
  "Too many login attempts":
    "Πολλές προσπάθειες σύνδεσης. Παρακαλώ περιμένετε 15 λεπτά.",
  "Too many requests":
    "Πολλά αιτήματα στο σύστημα. Παρακαλώ περιμένετε λίγα λεπτά.",
  "Login failed. Please try again.":
    "Η σύνδεση απέτυχε. Παρακαλώ δοκιμάστε ξανά.",
  "The service is temporarily unavailable. Your credentials were not rejected. Please try again later.":
    "Η υπηρεσία δεν είναι προσωρινά διαθέσιμη. Τα στοιχεία σύνδεσής σας δεν απορρίφθηκαν. Παρακαλώ δοκιμάστε ξανά αργότερα.",
  "Contact administrator for account access":
    "Επικοινωνήστε με τον διαχειριστή του συστήματος",
  "Login to your store account": "Συνδεθείτε στο λογαριασμό σας",
  "User Settings": "Ρυθμίσεις χρήστη",
  "Keyboard shortcuts": "Συντομεύσεις πληκτρολογίου",
  "Hold the master key to reveal shortcuts, then press a key to jump.":
    "Κρατήστε πατημένο το βασικό πλήκτρο για να εμφανιστούν οι συντομεύσεις και πατήστε ένα πλήκτρο για μετάβαση.",
  "Master key": "Βασικό πλήκτρο",
  "Saved on this device. With Cmd or Ctrl the tab letters start at E — the browser reserves Cmd/Ctrl+Q and W, so they can never be used.":
    "Αποθηκεύεται σε αυτή τη συσκευή. Με Cmd ή Ctrl τα γράμματα των καρτελών ξεκινούν από το E — ο περιηγητής δεσμεύει τα Cmd/Ctrl+Q και W και δεν μπορούν ποτέ να χρησιμοποιηθούν.",
  "While held, number keys open the operations pages (top to bottom); D opens Dashboard and B opens the B.R.O. Agent.":
    "Όσο το κρατάτε, τα αριθμητικά πλήκτρα ανοίγουν τις σελίδες λειτουργιών (από πάνω προς τα κάτω)· το D ανοίγει τον Πίνακα Ελέγχου και το B τον B.R.O. Agent.",
  "The letter row switches the current page's tabs, left to right.":
    "Η σειρά γραμμάτων εναλλάσσει τις καρτέλες της τρέχουσας σελίδας, από αριστερά προς τα δεξιά.",
  "Backspace jumps back to the previous page; hold it to peek and release to snap back.":
    "Το Backspace επιστρέφει στην προηγούμενη σελίδα· κρατήστε το για προεπισκόπηση και αφήστε το για να επιστρέψετε.",
  "Account Information": "Πληροφορίες λογαριασμού",
  "Store Name": "Όνομα καταστήματος",
  "Store Tax ID": "ΑΦΜ καταστήματος",
  "Business Profession": "Επάγγελμα",
  "Business Address": "Διεύθυνση επιχείρησης",
  "Change Password": "Αλλαγή κωδικού πρόσβασης",
  "Current Password": "Τρέχων κωδικός",
  "New Password": "Νέος κωδικός",
  "Confirm Password": "Επιβεβαίωση κωδικού",
  "Password must be at least 8 characters long":
    "Ο κωδικός πρέπει να έχει τουλάχιστον 8 χαρακτήρες",
  "Password must contain at least one uppercase letter":
    "Ο κωδικός πρέπει να περιέχει τουλάχιστον ένα κεφαλαίο γράμμα",
  "Password must contain at least one lowercase letter":
    "Ο κωδικός πρέπει να περιέχει τουλάχιστον ένα μικρό γράμμα",
  "Password must contain at least one number":
    "Ο κωδικός πρέπει να περιέχει τουλάχιστον έναν αριθμό",
  "Password must contain at least one special character":
    "Ο κωδικός πρέπει να περιέχει τουλάχιστον έναν ειδικό χαρακτήρα",
  "Current password is incorrect": "Ο τρέχων κωδικός είναι λανθασμένος",
  "Password changed successfully": "Ο κωδικός άλλαξε με επιτυχία",
  "Session expired. Please login again.": "Η συνεδρία έληξε. Συνδεθείτε ξανά.",
  "Last login": "Τελευταία σύνδεση",
  Never: "Ποτέ",
  "Not Available": "Μη Διαθέσιμο",
  "No data": "Χωρίς δεδομένα",
  "First Name": "Όνομα",
  "Last Name": "Επώνυμο",
  "Date of Birth": "Ημερομηνία γέννησης",
  "Enter first name": "Εισάγετε το όνομα",
  "Enter last name": "Εισάγετε το επώνυμο",
  "Manage your profile information":
    "Διαχειριστείτε τις πληροφορίες του προφίλ σας",
  "Change profile photo": "Αλλαγή φωτογραφίας προφίλ",
  "Profile photo": "Φωτογραφία προφίλ",
  "No image uploaded yet": "Δεν έχει μεταφορτωθεί ακόμη εικόνα",
  "Upload image": "Μεταφόρτωση εικόνας",
  "Image link": "Σύνδεσμος εικόνας",
  "Load image link": "Φόρτωση συνδέσμου εικόνας",
  "https://example.com/photo.jpg": "https://example.com/photo.jpg",
  Zoom: "Ζουμ",
  "Save photo": "Αποθήκευση φωτογραφίας",
  "Avatar updated": "Η φωτογραφία ενημερώθηκε",
  "Avatar removed": "Η φωτογραφία αφαιρέθηκε",
  "The profile photo has been saved.": "Η φωτογραφία προφίλ αποθηκεύτηκε.",
  "The profile photo has been removed.": "Η φωτογραφία προφίλ αφαιρέθηκε.",
  "The profile photo could not be removed.":
    "Δεν ήταν δυνατή η αφαίρεση της φωτογραφίας προφίλ.",
  "Couldn't load image": "Δεν ήταν δυνατή η φόρτωση εικόνας",
  "The image could not be loaded.": "Δεν ήταν δυνατή η φόρτωση της εικόνας.",
  "The avatar image could not be uploaded.":
    "Δεν ήταν δυνατή η μεταφόρτωση της φωτογραφίας.",
  "The avatar image could not be saved.":
    "Δεν ήταν δυνατή η αποθήκευση της φωτογραφίας.",
  "The avatar image could not be prepared.":
    "Δεν ήταν δυνατή η προετοιμασία της φωτογραφίας.",
  "The avatar image could not be cached.":
    "Δεν ήταν δυνατή η αποθήκευση της φωτογραφίας στην τοπική μνήμη.",
  "Avatar image could not be loaded":
    "Δεν ήταν δυνατή η φόρτωση της φωτογραφίας",
  "Please use a JPG, PNG, or WebP image.":
    "Χρησιμοποιήστε εικόνα JPG, PNG ή WebP.",
  "Please use an image smaller than 8 MB.":
    "Χρησιμοποιήστε εικόνα μικρότερη από 8 MB.",
  "Please use a valid http or https image link.":
    "Χρησιμοποιήστε έγκυρο σύνδεσμο εικόνας http ή https.",
  "Please use a valid https image link.":
    "Χρησιμοποιήστε έγκυρο σύνδεσμο εικόνας https.",
  "The image link could not be loaded.":
    "Δεν ήταν δυνατή η φόρτωση του συνδέσμου εικόνας.",
  "The image could not be decoded.": "Δεν ήταν δυνατή η ανάγνωση της εικόνας.",
  "Image processing is not available in this browser.":
    "Η επεξεργασία εικόνας δεν είναι διαθέσιμη σε αυτό το πρόγραμμα περιήγησης.",
  "Edit Profile": "Επεξεργασία προφίλ",
  "Save Changes": "Αποθήκευση αλλαγών",
  "Profile updated": "Το προφίλ ενημερώθηκε",
  "Your profile has been updated successfully.":
    "Το προφίλ σας ενημερώθηκε με επιτυχία.",
  "Verify Your Password": "Επαληθεύστε τον κωδικό σας",
  "Enter your password to make changes to your account":
    "Εισάγετε τον κωδικό σας για να κάνετε αλλαγές στο λογαριασμό σας",
  "Enter your password to save changes":
    "Εισάγετε τον κωδικό σας για να αποθηκεύσετε τις αλλαγές",
  "Password is required": "Ο κωδικός είναι υποχρεωτικός",
  "Username or Email is required":
    "Το όνομα χρήστη ή το email είναι υποχρεωτικά",
  "Username must be 4-20 characters, letters, numbers, hyphens and underscores only, no spaces":
    "Το όνομα χρήστη πρέπει να περιέχει 4-20 χαρακτήρες, μόνο γράμματα, αριθμούς, παύλες και κάτω παύλες, χωρίς κενά",
  "Please verify that you are human":
    "Παρακαλώ επιβεβαιώστε ότι είστε ανθρώπινο πρόσωπο",
  "Verification failed. Please try again.":
    "Η επαλήθευση απέτυχε. Παρακαλώ προσπαθήστε ξανά.",
  "Enter username": "Εισάγετε το όνομα χρήστη",
  Profile: "Προφίλ",
  "Changing your password will end all active sessions on other devices. You will need to log in again.":
    "Η αλλαγή του κωδικού σας θα τερματίσει όλες τις ενεργές συνεδρίες σε άλλες συσκευές. Θα χρειαστεί να συνδεθείτε ξανά.",
  "Confirm New Password": "Επιβεβαίωση νέου κωδικού",
  "Enter current password": "Εισάγετε τον τρέχοντα κωδικό",
  "Use your current password to confirm":
    "Χρησιμοποιήστε τον τρέχοντα κωδικό σας για επιβεβαίωση",
  "Enter new password": "Εισάγετε τον νέο κωδικό",
  "Choose a new strong password": "Επιλέξτε έναν νέο ισχυρό κωδικό",
  "Confirm new password": "Επιβεβαιώστε τον νέο κωδικό",
  "Repeat the new password": "Επαναλάβετε τον νέο κωδικό",
  "All password fields are required.":
    "Όλα τα πεδία κωδικού είναι υποχρεωτικά.",
  "New passwords do not match.": "Οι νέοι κωδικοί δεν ταιριάζουν.",
  "Password must be at least 10 characters and contain uppercase, lowercase, number, and special character.":
    "Ο κωδικός πρέπει να έχει τουλάχιστον 10 χαρακτήρες και να περιέχει κεφαλαίο, πεζό, αριθμό και ειδικό χαρακτήρα.",
  Success: "Επιτυχία",
  "Password changed successfully. Please log in again on all your devices.":
    "Ο κωδικός άλλαξε με επιτυχία. Συνδεθείτε ξανά σε όλες τις συσκευές σας.",
  "Failed to change password.": "Αποτυχία αλλαγής κωδικού.",
  "Changing...": "Αλλαγή...",
  "Editing profile will end all active sessions if you change your username. You will need to log in again.":
    "Η επεξεργασία του προφίλ θα τερματίσει όλες τις ενεργές συνεδρίες εάν αλλάξετε το όνομα χρήστη σας. Θα χρειαστεί να συνδεθείτε ξανά.",
  "Password Requirements": "Απαιτήσεις κωδικού",
  "At least 10 characters": "Τουλάχιστον 10 χαρακτήρες",
  "At least one uppercase letter": "Τουλάχιστον ένα κεφαλαίο γράμμα",
  "At least one lowercase letter": "Τουλάχιστον ένα μικρό γράμμα",
  "At least one number": "Τουλάχιστον ένας αριθμός",
  "At least one special character": "Τουλάχιστον ένας ειδικός χαρακτήρας",
  Verify: "Επαλήθευση",
  Verifying: "Επαληθεύεται...",
  Saving: "Αποθήκευση...",

  // Multi-Factor Authentication (MFA)
  "Security & Authentication": "Ασφάλεια & Ταυτοποίηση",
  "Protect your account with two-factor authentication":
    "Προστατέψτε τον λογαριασμό σας με έλεγχο ταυτότητας δύο παραγόντων",
  "Two-Factor Authentication": "Έλεγχος Ταυτότητας Δύο Παραγόντων",
  "Your account is protected with 2FA":
    "Ο λογαριασμός σας προστατεύεται με 2FA",
  "Add an extra layer of security to your account":
    "Προσθέστε ένα επιπλέον επίπεδο ασφαλείας στον λογαριασμό σας",
  "Authenticator App": "Εφαρμογή Ταυτοποίησης",
  "Configured and active": "Ρυθμισμένη και ενεργή",
  Remove: "Αφαίρεση",
  Update: "Ενημέρωση",
  "Backup Codes": "Κωδικοί Εφεδρείας",
  "Backup Code": "Κωδικός Εφεδρείας",
  "unused codes remaining": "αχρησιμοποίητοι κωδικοί απομένουν",
  "Recovery codes for account access":
    "Κωδικοί ανάκτησης για πρόσβαση στο λογαριασμό",
  Regenerate: "Αναδημιουργία",
  "Regenerate Backup Codes": "Αναδημιουργία Κωδικών Εφεδρείας",
  "Generating...": "Δημιουργία...",
  "Loading...": "Φόρτωση...",
  "Verifying...": "Επαλήθευση...",
  Recreate: "Αναδημιουργία",
  "Enable 2FA to secure your account with authenticator apps like Google Authenticator or Authy.":
    "Ενεργοποιήστε το 2FA για να ασφαλίσετε τον λογαριασμό σας με εφαρμογές όπως το Google Authenticator ή το Authy.",
  "Enable Two-Factor Authentication":
    "Ενεργοποίηση Ελέγχου Ταυτότητας Δύο Παραγόντων",
  "Scan QR Code": "Σάρωση Κωδικού QR",
  "Verify Code": "Επαλήθευση Κωδικού",
  "Save Backup Codes": "Αποθήκευση Κωδικών Εφεδρείας",
  "Enter your password to continue":
    "Εισαγάγετε τον κωδικό σας για να συνεχίσετε",
  "Scan this QR code with your authenticator app":
    "Σαρώστε αυτόν τον κωδικό QR με την εφαρμογή ταυτοποίησης",
  "Enter the 6-digit code from your app":
    "Εισαγάγετε τον 6ψήφιο κωδικό από την εφαρμογή σας",
  "Enter the 6-digit code from your authenticator app":
    "Εισαγάγετε τον 6ψήφιο κωδικό από την εφαρμογή ταυτοποίησης",
  "Save these codes in a secure location":
    "Αποθηκεύστε αυτούς τους κωδικούς σε ασφαλές μέρος",
  "iCal URL Placeholder": "https://www.airbnb.com/calendar/ical/...",
  "Password required": "Απαιτείται κωδικός πρόσβασης",
  "Failed to initialize MFA setup": "Αποτυχία έναρξης ρύθμισης MFA",
  "Setup failed": "Η ρύθμιση απέτυχε",
  "Please enter a valid 6-digit code":
    "Παρακαλώ εισαγάγετε έναν έγκυρο 6ψήφιο κωδικό",
  "Two-factor authentication enabled successfully":
    "Ο έλεγχος ταυτότητας δύο παραγόντων ενεργοποιήθηκε επιτυχώς",
  "Authenticator app recreated successfully":
    "Η εφαρμογή ταυτοποίησης αναδημιουργήθηκε επιτυχώς",
  "Invalid verification code": "Μη έγκυρος κωδικός επαλήθευσης",
  "Verification failed": "Η επαλήθευση απέτυχε",
  "Server error. Please try again.":
    "Σφάλμα διακομιστή. Παρακαλώ δοκιμάστε ξανά.",
  "Invalid password": "Μη έγκυρος κωδικός πρόσβασης",
  "TOTP already enabled": "Το TOTP είναι ήδη ενεργοποιημένο",
  "Password and verification code required":
    "Απαιτείται κωδικός πρόσβασης και κωδικός επαλήθευσης",
  "Two-factor authentication disabled":
    "Ο έλεγχος ταυτότητας δύο παραγόντων απενεργοποιήθηκε",
  "Failed to disable MFA": "Αποτυχία απενεργοποίησης MFA",
  "Enter your password to generate new backup codes:":
    "Εισαγάγετε τον κωδικό σας για να δημιουργήσετε νέους κωδικούς εφεδρείας:",
  "New backup codes generated": "Νέοι κωδικοί εφεδρείας δημιουργήθηκαν",
  "Failed to generate backup codes": "Αποτυχία δημιουργίας κωδικών εφεδρείας",
  "Too many verification attempts. Please try again later.":
    "Πάρα πολλές προσπάθειες επαλήθευσης. Παρακαλώ δοκιμάστε ξανά αργότερα.",
  "User not found": "Ο χρήστης δεν βρέθηκε",
  "Invalid verification code format": "Μη έγκυρη μορφή κωδικού επαλήθευσης",
  "TOTP setup not initiated": "Η ρύθμιση TOTP δεν έχει ξεκινήσει",
  "Valid 6-digit code required": "Απαιτείται έγκυρος 6ψήφιος κωδικός",
  "TOTP not enabled": "Το TOTP δεν είναι ενεργοποιημένο",
  "Failed to fetch MFA status": "Αποτυχία φόρτωσης κατάστασης MFA",
  "Failed to setup authenticator": "Αποτυχία ρύθμισης εφαρμογής ταυτοποίησης",
  "Failed to enable authenticator":
    "Αποτυχία ενεργοποίησης εφαρμογής ταυτοποίησης",
  "Failed to disable authenticator":
    "Αποτυχία απενεργοποίησης εφαρμογής ταυτοποίησης",
  Copied: "Αντιγράφηκε",
  "All backup codes copied to clipboard":
    "Όλοι οι κωδικοί εφεδρείας αντιγράφηκαν στο πρόχειρο",
  "Failed to load MFA settings": "Αποτυχία φόρτωσης ρυθμίσεων MFA",
  "Verify and Login": "Επαλήθευση και Σύνδεση",
  "Back to Login": "Επιστροφή στη Σύνδεση",
  "Use Backup Code Instead": "Χρήση εφεδρικού κωδικού",
  "Use Authenticator App Instead": "Χρήση εφαρμογής ταυτοποίησης",
  "Enter one of your backup codes":
    "Εισαγάγετε έναν από τους κωδικούς εφεδρείας σας",
  "Enter your verification code": "Εισαγάγετε τον κωδικό επαλήθευσης",
  "Please enter a valid backup code (XXXX-XXXX)":
    "Παρακαλώ εισάγετε έναν έγκυρο κωδικό εφεδρείας (XXXX-XXXX)",
  "Or enter this key manually:": "Ή εισαγάγετε αυτό το κλειδί χειροκίνητα:",
  "I've scanned the code": "Έχω σαρώσει τον κωδικό",
  "Verification Code": "Κωδικός Επαλήθευσης",
  "Verify and Enable": "Επαλήθευση και Ενεργοποίηση",
  "Back to QR Code": "Επιστροφή στον κωδικό QR",
  "Save these codes in a secure location. Each code can only be used once.":
    "Αποθηκεύστε αυτούς τους κωδικούς σε ασφαλές μέρος. Κάθε κωδικός μπορεί να χρησιμοποιηθεί μόνο μία φορά.",
  "Copy All Codes": "Αντιγραφή Όλων των Κωδικών",
  "I've Saved My Codes": "Έχω Αποθηκεύσει τους Κωδικούς μου",
  "Disable Two-Factor Authentication":
    "Απενεργοποίηση Ελέγχου Ταυτότητας Δύο Παραγόντων",
  "Enter your password and current verification code to disable 2FA":
    "Εισαγάγετε τον κωδικό σας και τον τρέχοντα κωδικό επαλήθευσης για να απενεργοποιήσετε το 2FA",
  "Your account will be less secure without two-factor authentication":
    "Ο λογαριασμός σας θα είναι λιγότερο ασφαλής χωρίς έλεγχο ταυτότητας δύο παραγόντων",
  "Disabling...": "Απενεργοποίηση...",
  "Disable 2FA": "Απενεργοποίηση 2FA",
  "Your New Backup Codes": "Οι Νέοι σας Κωδικοί Εφεδρείας",
  "Save these codes in a secure location. Your old codes are now invalid.":
    "Αποθηκεύστε αυτούς τους κωδικούς σε ασφαλές μέρος. Οι παλιοί σας κωδικοί δεν ισχύουν πλέον.",
  Done: "Ολοκληρώθηκε",
  "QR Code": "Κωδικός QR",

  // Dashboard
  "Overview of your business metrics":
    "Επισκόπηση των μετρικών της επιχείρησής σας",
  "Total Bills": "Σύνολο λογαριασμών",
  "Bills from suppliers": "Λογαριασμοί σε προμηθευτές",
  "Outstanding payments": "Εκκρεμείς οφειλές",
  "Unpaid bills amount": "Σύνολο ανεξόφλητων λογαριασμών",
  "Today's Sales": "Σημερινές Πωλήσεις",
  "Total revenue today": "Συνολικά έσοδα σήμερα",
  "This Month": "Αυτό το Μήνα",
  "Monthly revenue": "Μηνιαία έσοδα",
  "Cash on Hand": "Μετρητά στο Χέρι",
  "Available cash after base amount": "Διαθέσιμα μετρητά μετά το βασικό ποσό",
  "Store Information": "Πληροφορίες Καταστήματος",
  "Store Details": "Λεπτομέρειες Καταστήματος",

  // Bills Page
  "Manage your bills and suppliers":
    "Διαχειριστείτε τους λογαριασμούς και τους προμηθευτές σας",
  "Add Bill": "Προσθήκη Λογαριασμού",
  "Add New Bill": "Προσθήκη Νέου Λογαριασμού",
  "Edit Bill": "Επεξεργασία Λογαριασμού",
  "Bill Details": "Λεπτομέρειες Λογαριασμού",
  "New Supplier": "Νέος Προμηθευτής",
  Supplier: "Προμηθευτής",
  "Select supplier": "Επιλέξτε προμηθευτή",
  "Bill Date": "Ημερομηνία Λογαριασμού",
  "Amount (€)": "Ποσό (€)",
  "Payment Status": "Κατάσταση Πληρωμής",
  Unpaid: "Ανεξόφλητο",
  "Partially paid": "Μερικώς πληρωμένο",
  "Partially Paid": "Μερικώς Πληρωμένο",
  "Fully Paid": "Πλήρως Πληρωμένο",
  "Paid Amount (€)": "Πληρωμένο Ποσό (€)",
  Cancel: "Ακύρωση",
  "New customer": "Νέος πελάτης",
  "New product / service": "Νέο προϊόν / υπηρεσία",
  "New vehicle": "Νέο όχημα",
  "New supplier": "Νέος προμηθευτής",
  "New inventory item": "Νέο είδος αποθήκης",
  "New category": "Νέα κατηγορία",
  None: "Κανένα",
  "Save Bill": "Αποθήκευση Λογαριασμού",
  "Supplier Name *": "Όνομα Προμηθευτή *",
  "Tax ID *": "Αριθμός ΑΦΜ *",
  Phone: "Τηλέφωνο",
  "Phone number": "Αριθμός τηλεφώνου",
  "Create Supplier": "Δημιουργία Προμηθευτή",
  "Bill created": "Λογαριασμός δημιουργήθηκε",
  "The bill has been saved successfully.":
    "Ο λογαριασμός έχει αποθηκευθεί με επιτυχία.",
  "Bill updated": "Λογαριασμός ενημερώθηκε",
  "Supplier created": "Προμηθευτής δημιουργήθηκε",
  "New supplier has been added successfully.":
    "Ο νέος προμηθευτής έχει προστεθεί με επιτυχία.",
  "Validation error": "Σφάλμα Επικύρωσης",
  "Validation failed": "Η επικύρωση απέτυχε",
  "Please fill in all required fields":
    "Παρακαλώ συμπληρώστε όλα τα απαιτούμενα πεδία",
  "Supplier name and tax ID are required":
    "Απαιτείται το όνομα προμηθευτή και ο αριθμός ΑΦΜ",
  "Invalid tax ID format. Please use the format: 123456789":
    "Μη έγκυρη μορφή ΑΦΜ. Παρακαλώ χρησιμοποιήστε τη μορφή: 123456789",
  "Phone number must be exactly 10 digits":
    "Το τηλέφωνο πρέπει να είναι ακριβώς 10 ψηφία",
  "Email must contain @ symbol": "Το email πρέπει να περιέχει το σύμβολο @",
  "Paid amount must be less than the full bill amount for partially paid status":
    "Το πληρωμένο ποσό πρέπει να είναι λιγότερο από το συνολικό ποσό του λογαριασμού",
  "Paid amount must be greater than 0 for partially paid status":
    "Το πληρωμένο ποσό πρέπει να είναι μεγαλύτερο από 0 για μερικώς πληρωμένο",
  Date: "Ημερομηνία",
  Amount: "Ποσό",
  Paid: "Πληρωμένο",
  Status: "Κατάσταση",
  Remaining: "Εναπομένον",
  Actions: "Ενέργειες",
  "No bills found. Add your first bill to get started.":
    "Δεν βρέθηκαν λογαριασμοί. Προσθέστε τον πρώτο σας λογαριασμό για να ξεκινήσετε.",
  "Bill deleted": "Λογαριασμός διαγράφηκε",
  bills: "λογαριασμοί",
  "The bill has been removed successfully.":
    "Ο λογαριασμός έχει αφαιρεθεί με επιτυχία.",
  "Are you sure you want to delete this bill?":
    "Είστε σίγουροι ότι θέλετε να διαγράψετε αυτό το λογαριασμό;",
  Suppliers: "Προμηθευτές",
  Name: "Όνομα",
  "Tax ID": "ΑΦΜ",
  "No suppliers found. Add one when creating a bill.":
    "Δεν βρέθηκαν προμηθευτές. Προσθέστε έναν κατά τη δημιουργία λογαριασμού.",
  "Edit Supplier": "Επεξεργασία Προμηθευτή",
  "Update Supplier": "Ενημέρωση Προμηθευτή",
  "Supplier updated": "Προμηθευτής ενημερώθηκε",
  "The supplier has been updated successfully.":
    "Ο προμηθευτής έχει ενημερωθεί με επιτυχία.",
  "Supplier deleted": "Προμηθευτής διαγράφηκε",
  "The supplier has been removed successfully.":
    "Ο προμηθευτής έχει αφαιρεθεί με επιτυχία.",
  "Are you sure you want to delete this supplier?":
    "Είστε σίγουροι ότι θέλετε να διαγράψετε αυτό το προμηθευτή;",
  "Failed to delete supplier. Please try again.":
    "Αποτυχία διαγραφής προμηθευτή. Παρακαλώ προσπαθήστε ξανά.",
  "Failed to save supplier. Please try again.":
    "Αποτυχία αποθήκευσης προμηθευτή. Παρακαλώ προσπαθήστε ξανά.",
  "Cannot delete supplier with existing bills":
    "Δεν μπορείτε να διαγράψετε προμηθευτή με υπάρχοντες λογαριασμούς",
  "Search bills (date, supplier, amount, status, etc.)":
    "Αναζήτηση λογαριασμών (ημερομηνία, προμηθευτής, ποσό, κατάσταση, κλπ.)",
  "No bills match your search.":
    "Δεν υπάρχουν λογαριασμοί που ταιριάζουν με την αναζήτησή σας.",
  "Search suppliers (name, tax ID, phone, email)":
    "Αναζήτηση προμηθευτών (όνομα, ΑΦΜ, τηλέφωνο, email)",
  "No suppliers match your search.":
    "Δεν υπάρχουν προμηθευτές που ταιριάζουν με την αναζήτησή σας.",
  "Clear search": "Εκκαθάριση αναζήτησης",
  "Search sales (date, amount, etc.)":
    "Αναζήτηση καταχωρήσεων (ημερομηνία, ποσό, κλπ.)",
  "Search sales (customer, company, amount, date, etc.)":
    "Αναζήτηση πωλήσεων (πελάτης, εταιρεία, ποσό, ημερομηνία, κλπ.)",
  "No sales records match your search.":
    "Δεν υπάρχουν αρχεία καταχωρήσεων που ταιριάζουν με την αναζήτησή σας.",
  "Unknown customer": "Άγνωστος πελάτης",
  "Invalid customer selected": "Μη έγκυρος πελάτης",

  // Register Closure
  "Register Closure": "Κλείσιμο Ταμείου",
  "Daily register reconciliation": "Ημερήσια συμφωνία ταμείου",
  "Record and reconcile daily register closings against recorded sales.":
    "Καταγραφή και συμφωνία ημερήσιου κλεισίματος ταμείου με τις καταγεγραμμένες πωλήσεις.",
  "Add Closure": "Νέο Κλείσιμο",
  "Edit Closure": "Επεξεργασία Κλεισίματος",
  "New Register Closure": "Νέο Κλείσιμο Ταμείου",
  "Edit Register Closure": "Επεξεργασία Κλεισίματος Ταμείου",
  "Opening Cash": "Μετρητά Εκκίνησης",
  "Card Sales": "Κάρτα/Τραπεζική Μεταφορά",
  "Card/Bank Sales": "Κάρτα/Τραπεζική Μεταφορά",
  "Expected Card/Bank Sales":
    "Αναμενόμενες Πωλήσεις Κάρτας/Τραπεζικής Μεταφοράς",
  "Closing Cash": "Μετρητά Κλεισίματος",
  "Expected Sales": "Αναμενόμενες Πωλήσεις",
  "Expected Cash": "Αναμενόμενα Μετρητά",
  Declared: "Δηλωθέν",
  Expected: "Αναμενόμενο",
  Variance: "Απόκλιση",
  Over: "Πλεόνασμα",
  Short: "Έλλειμμα",
  Balanced: "Ισοσκελισμένο",
  "Measured daily income": "Μετρημένα έσοδα ημέρας",
  "Z total + unregistered cash": "Σύνολο Ζ + μη καταχωρημένα μετρητά",
  "To bank": "Για κατάθεση",
  "Add a note explaining the cash drawer difference":
    "Προσθέστε σημείωση που εξηγεί τη διαφορά μετρητών του ταμείου",
  "Saving will record {{count}} reconciliation warning(s)":
    "Η αποθήκευση θα καταγράψει {{count}} προειδοποίηση(-εις) συμφωνίας",
  "Location is required": "Η τοποθεσία είναι υποχρεωτική",
  "Reconciliation Warnings": "Προειδοποιήσεις Συμφωνίας",
  "Sales Total Mismatch": "Απόκλιση Συνόλου Πωλήσεων",
  "Card/Bank Sales Mismatch": "Απόκλιση Πωλήσεων Κάρτας/Τραπεζικής Μεταφοράς",
  "Cash Total Mismatch": "Απόκλιση Μετρητών",
  "The declared total sales do not match the recorded customer sales for this date.":
    "Το δηλωθέν σύνολο πωλήσεων δεν ταιριάζει με τις καταγεγραμμένες πωλήσεις πελατών για αυτή την ημερομηνία.",
  "The declared card/bank sales do not match the recorded card/bank customer sales for this date.":
    "Οι δηλωθείσες πωλήσεις κάρτας/τραπεζικής μεταφοράς δεν ταιριάζουν με τις καταγεγραμμένες πωλήσεις κάρτας/τραπεζικής μεταφοράς πελατών για αυτή την ημερομηνία.",
  "The declared cash sales do not match the recorded cash customer sales for this date.":
    "Τα δηλωθέντα μετρητά δεν ταιριάζουν με τις καταγεγραμμένες πωλήσεις μετρητών πελατών για αυτή την ημερομηνία.",
  "The closing cash does not match the expected amount (opening cash + cash sales).":
    "Τα μετρητά κλεισίματος δεν ταιριάζουν με το αναμενόμενο ποσό (μετρητά ανοίγματος + πωλήσεις μετρητών).",
  Reconciled: "Συμφωνημένο",
  Warnings: "Προειδοποιήσεις",
  "No warnings": "Χωρίς προειδοποιήσεις",
  "Register closure saved": "Κλείσιμο ταμείου αποθηκεύτηκε",
  "Register closure saved successfully.":
    "Το κλείσιμο ταμείου αποθηκεύτηκε επιτυχώς.",
  "Failed to save register closure.":
    "Αποτυχία αποθήκευσης κλεισίματος ταμείου.",
  "Register closure deleted": "Κλείσιμο ταμείου διαγράφηκε",
  "Register closure deleted successfully.":
    "Το κλείσιμο ταμείου διαγράφηκε επιτυχώς.",
  "Failed to delete register closure.":
    "Αποτυχία διαγραφής κλεισίματος ταμείου.",
  "A register closure already exists for this date":
    "Υπάρχει ήδη κλείσιμο ταμείου για αυτή την ημερομηνία",
  "Add your first register closure to start tracking daily reconciliation.":
    "Προσθέστε το πρώτο κλείσιμο ταμείου για να ξεκινήσετε την παρακολούθηση ημερήσιας συμφωνίας.",
  "Search by date or notes...": "Αναζήτηση κατά ημερομηνία ή σημειώσεις...",
  "Search by public ID, date or notes...":
    "Αναζήτηση με δημόσιο ID, ημερομηνία ή σημειώσεις...",
  "register closures": "κλεισίματα ταμείου",
  Reconciliation: "Συμφωνία",
  "Opening cash at start of day": "Μετρητά στην αρχή της ημέρας",
  "Total cash sales for the day": "Σύνολο πωλήσεων σε μετρητά",
  "Total card/POS sales for the day":
    "Σύνολο πωλήσεων με κάρτα/τραπεζική μεταφορά",
  "Counted cash in register at end of day":
    "Μετρημένα μετρητά στο ταμείο στο τέλος της ημέρας",
  "Register Closures": "Κλεισίματα Ταμείου",
  "No register closures yet": "Δεν υπάρχουν ακόμα κλεισίματα ταμείου",
  "Total Entries": "Σύνολο Καταχωρήσεων",
  "Total Cash Sales": "Σύνολο Πωλήσεων Μετρητών",
  "Total Declared Sales": "Σύνολο Δηλωθέντων Πωλήσεων",
  "Total Card Sales": "Σύνολο Πωλήσεων Κάρτας/Τραπεζικής Μεταφοράς",
  "Total Cash Mismatch": "Σύνολο Απόκλισης Μετρητών",
  "Delete register closure?": "Διαγραφή κλεισίματος ταμείου;",
  "This action cannot be undone. The register closure record will be permanently deleted.":
    "Αυτή η ενέργεια δεν μπορεί να αναιρεθεί. Η εγγραφή κλεισίματος ταμείου θα διαγραφεί οριστικά.",
  "Amounts must be zero or positive.":
    "Τα ποσά πρέπει να είναι μηδέν ή θετικά.",
  "Cash sales, card sales and closing cash are required.":
    "Απαιτούνται πωλήσεις μετρητών, πωλήσεις κάρτας/τραπεζικής μεταφοράς και μετρητά κλεισίματος.",
  "Optional notes about this closure":
    "Προαιρετικές σημειώσεις για αυτό το κλείσιμο",
  "Enter total to auto-fill the other":
    "Εισάγετε σύνολο για αυτόματη συμπλήρωση",
  "Create your organization first to unlock register closure tracking.":
    "Δημιουργήστε πρώτα τον οργανισμό σας για να ξεκλειδώσετε την παρακολούθηση κλεισίματος ταμείου.",
  warning: "προειδοποίηση",
  "Show suggestions": "Εμφάνιση προτάσεων",
  "Show days with sales but no register closure record.":
    "Εμφάνιση ημερών με πωλήσεις χωρίς εγγραφή κλεισίματος ταμείου.",
  Suggested: "Προτεινόμενο",
  "Accept suggestion": "Αποδοχή πρότασης",
  "Dismiss suggestion": "Απόρριψη πρότασης",
  "Register closure created": "Κλείσιμο ταμείου δημιουργήθηκε",
  "Register closure created from sales data.":
    "Το κλείσιμο ταμείου δημιουργήθηκε από δεδομένα πωλήσεων.",
  "Failed to create register closure.":
    "Αποτυχία δημιουργίας κλεισίματος ταμείου.",
  suggestions: "προτάσεις",

  // Sales Page
  "Track daily sales and cash register":
    "Παρακολουθήστε τις ημερήσιες πωλήσεις και το ταμείο",
  "Add Sale": "Προσθήκη Καταχώρησης",
  "Record Daily Sale": "Ημερήσια Καταχώρηση",
  "Edit Sale": "Επεξεργασία Καταχώρησης",
  "POS Sales (€)": "Έσοδα Κάρτας/Τραπεζικής Μεταφοράς (€)",
  "Sales through POS": "Έσοδα μέσω κάρτας/τραπεζικής μεταφοράς",
  "Cash Sales (€)": "Συνολικά Έσοδα - Ζ (€)",
  "Sales with cash": "Συνολικά νόμιμα έσοδα ημέρας",
  "Total Daily Revenue": "Συνολικά Έσοδα ημέρας",
  "Register Balance (€)": "Συνολικά Μετρητά Ταμείου (€)",
  "Total in register": "Σύνολο στο ταμείο",
  "Save Sale": "Αποθήκευση Καταχώρησης",
  "Sale recorded": "Καταχώρηση ολοκληρώθηκε",
  "Daily sales data has been saved successfully.":
    "Η καταχώρηση έχει αποθηκευθεί με επιτυχία.",
  "Sale updated": "Καταχώρηση ενημερώθηκε",
  "Please fill in all fields": "Παρακαλώ συμπληρώστε όλα τα πεδία",
  "A sale entry already exists for this date. Only one entry per day is allowed.":
    "Υπάρχει ήδη καταχώρηση πώλησης για αυτήν την ημερομηνία. Επιτρέπεται μόνο μία καταχώρηση ανά ημέρα.",
  "Update the sale information below":
    "Ενημερώστε τα στοιχεία της καταχώρησης παρακάτω",
  "Enter the daily sales information":
    "Καταχωρήστε τα ημερήσια στοιχεία πωλήσεων",
  "POS Sales": "Κάρτα/Τραπεζική Μεταφορά",
  "Cash Sales": "Μετρητά (Ζ)",
  "Total Sales": "Συνολικά Έσοδα (Ζ)",
  "Total Sales (€)": "Συνολικά Έσοδα - Ζ (€)",
  "Register Balance": "Συνολικά Μετρητά Ταμείου",
  "No sales records found. Add your first entry to get started.":
    "Δεν βρέθηκαν αρχεία πωλήσεων. Προσθέστε την πρώτη σας καταχώρηση για να ξεκινήσετε.",
  "Sale deleted": "Πώληση διαγράφηκε",
  "The sale record has been removed successfully.":
    "Το αρχείο πώλησης έχει αφαιρεθεί με επιτυχία.",
  "Are you sure you want to delete this sale record?":
    "Είστε σίγουροι ότι θέλετε να διαγράψετε αυτό το αρχείο πώλησης;",

  // Settings Page
  "Configure your application settings":
    "Διαμορφώστε τις ρυθμίσεις της εφαρμογής σας",
  "Cash Register Settings": "Ρυθμίσεις Ταμείου",
  "Set the base amount that always stays in the register":
    "Ορίστε το βασικό ποσό που παραμένει πάντα στο ταμείο",
  "Base Register Amount (€)": "Βασικό Ποσό Ταμείου (€)",
  "This amount will be subtracted from the register balance in calculations":
    "Αυτό το ποσό θα αφαιρεθεί από το υπόλοιπο του ταμείου στους υπολογισμούς",
  "Save Settings": "Αποθήκευση Ρυθμίσεων",
  "Settings saved": "Ρυθμίσεις αποθηκεύτηκαν",
  "Your settings have been updated successfully.":
    "Οι ρυθμίσεις σας έχουν ενημερωθεί με επιτυχία.",

  // 404 Page
  "404": "404",
  "Oops! Page not found": "Ουπς! Η σελίδα δεν βρέθηκε",
  "Return to Home": "Επιστροφή στην Αρχική",
  "Go Back": "Πίσω",

  // Status badges
  UNPAID: "ΑΝΕΞΟΦΛΗΤΟ",
  "PARTIALLY PAID": "ΜΕΡΙΚΩΣ ΠΛΗΡΩΜΕΝΟ",
  PAID: "ΠΛΗΡΩΜΕΝΟ",

  // App Information
  "About LM Korvin": "Σχετικά με το LM Korvin",
  "Application information and version details":
    "Πληροφορίες εφαρμογής και λεπτομέρειες έκδοσης",
  Version: "Έκδοση",
  Author: "Δημιουργός",
  "Developed by": "Αναπτύχθηκε από",
  "LM Korvin team": "ομάδα LM Korvin",

  // Display Settings
  "Display Settings": "Ρυθμίσεις Εμφάνισης",
  "Customize the appearance of the application":
    "Προσαρμόστε την εμφάνιση της εφαρμογής",
  Theme: "Θέμα",
  Light: "Φωτεινό",
  Dark: "Σκοτεινό",
  "Choose your preferred color scheme":
    "Επιλέξτε το προτιμώμενό σας χρωματικό σχέδιο",

  // Cash Variance
  "Απόκλιση Μετρητών": "Απόκλιση Μετρητών",
  "All time cash variance": "Συνολική απόκλιση μετρητών",
  "All time income": "Συνολικά έσοδα",
  "Total store revenue": "Συνολικά έσοδα καταστήματος",

  // Charts
  "Sales Trend": "Τάση Πωλήσεων",
  "Last 30 days": "Τελευταίες 30 ημέρες",
  "Bills Status": "Κατάσταση Λογαριασμών",
  "Payment distribution": "Κατανομή πληρωμών",
  "Payment Methods": "Μέθοδοι Πληρωμής",
  "POS vs Cash vs Cash Variance payments - Per 1 Month":
    "POS vs Μετρητά vs Απόκλιση Μετρητών - Ανά 1 Μήνα",
  "Revenue Comparison": "Σύγκριση Εσόδων",
  "Monthly revenue over time": "Μηνιαία έσοδα ανά περίοδο",
  "Top Suppliers": "Κορυφαίοι Προμηθευτές",
  "By bill amount": "Κατά ποσό λογαριασμού",
  POS: "POS",
  Cash: "Μετρητά",
  "Cash Variance": "Απόκλιση Μετρητών",
  "1 Month": "1 Μήνας",
  "3 Months": "3 Μήνες",
  "6 Months": "6 Μήνες",
  "12 Months": "12 Μήνες",
  "All Time": "Όλα",
  "Revenue by day of week": "Έσοδα ανά ημέρα εβδομάδας",
  Spring: "Άνοιξη",
  Summer: "Καλοκαίρι",
  Fall: "Φθινόπωρο",
  Winter: "Χειμώνας",
  "Payments Made": "Πληρωθέντα",
  "Outstanding Balance": "Εκκρεμείς Οφειλές",
  Average: "Μέσος όρος",
  Total: "Σύνολο",
  Revenue: "Έσοδα",
  Sunday: "Κυριακή",
  Monday: "Δευτέρα",
  Tuesday: "Τρίτη",
  Wednesday: "Τετάρτη",
  Thursday: "Πέμπτη",
  Friday: "Παρασκευή",
  Saturday: "Σάββατο",
  "Total Cash Variance": "Συνολική Απόκλιση Μετρητών",
  "Paid So Far": "Πληρωμένα Μέχρι Τώρα",
  "vs Yesterday": "σε σχέση με Χθες",
  "vs Last Month": "σε σχέση με τον Προηγ. Μήνα",

  // Error messages
  Error: "Σφάλμα",
  "Couldn't save changes": "Δεν ήταν δυνατή η αποθήκευση",
  "Couldn't delete": "Δεν ήταν δυνατή η διαγραφή",
  "Couldn't connect": "Δεν ήταν δυνατή η σύνδεση",
  "Couldn't load data": "Δεν ήταν δυνατή η φόρτωση",
  "Something went wrong": "Κάτι πήγε στραβά",
  "Changes saved": "Αλλαγές αποθηκεύτηκαν",
  "Credential saved": "Διαπιστευτήριο αποθηκεύτηκε",
  "Credential removed": "Διαπιστευτήριο αφαιρέθηκε",
  "Gmail disconnected": "Gmail αποσυνδέθηκε",
  "Passkey added": "Κλειδί πρόσβασης προστέθηκε",
  "Passkey removed": "Κλειδί πρόσβασης αφαιρέθηκε",
  "Session revoked": "Συνεδρία ανακλήθηκε",
  "Sessions revoked": "Συνεδρίες ανακλήθηκαν",
  "Account linked": "Λογαριασμός συνδέθηκε",
  "Account unlinked": "Λογαριασμός αποσυνδέθηκε",
  "MFA enabled": "MFA ενεργοποιήθηκε",
  "MFA disabled": "MFA απενεργοποιήθηκε",
  "Codes regenerated": "Κωδικοί ανανεώθηκαν",
  "Member updated": "Μέλος ενημερώθηκε",
  "Invite sent": "Πρόσκληση εστάλη",
  "Organization updated": "Οργανισμός ενημερώθηκε",
  "Failed to save bill. Please try again.":
    "Αποτυχία αποθήκευσης λογαριασμού. Παρακαλώ προσπαθήστε ξανά.",
  "Failed to create supplier. Please try again.":
    "Αποτυχία δημιουργίας προμηθευτή. Παρακαλώ προσπαθήστε ξανά.",
  "Failed to save sale. Please try again.":
    "Αποτυχία αποθήκευσης πώλησης. Παρακαλώ προσπαθήστε ξανά.",
  "Failed to delete bill. Please try again.":
    "Αποτυχία διαγραφής λογαριασμού. Παρακαλώ προσπαθήστε ξανά.",
  "Failed to delete sale. Please try again.":
    "Αποτυχία διαγραφής πώλησης. Παρακαλώ προσπαθήστε ξανά.",
  "Failed to save settings. Please try again.":
    "Αποτυχία αποθήκευσης ρυθμίσεων. Παρακαλώ προσπαθήστε ξανά.",
  "Failed to load data. Please refresh the page.":
    "Αποτυχία φόρτωσης δεδομένων. Παρακαλώ ανανεώστε τη σελίδα.",
  "Failed to load customer sales. Please try again.":
    "Αποτυχία φόρτωσης πωλήσεων πελατών. Παρακαλώ προσπαθήστε ξανά.",
  "Network error. Please check your connection.":
    "Σφάλμα δικτύου. Παρακαλώ ελέγξτε τη σύνδεσή σας.",

  // Delete Confirmation Dialog
  Delete: "Διαγραφή",
  Deleting: "Διαγραφή",
  Send: "Αποστολή",
  Sending: "Αποστολή",
  "Delete Bill": "Διαγραφή Λογαριασμού",
  "Delete Supplier": "Διαγραφή Προμηθευτή",
  "Delete Sale": "Διαγραφή Καταχώρησης",
  "This action cannot be undone.": "Αυτή η ενέργεια δεν μπορεί να αναιρεθεί.",
  "This supplier will be permanently deleted. This action cannot be undone.":
    "Ο προμηθευτής θα διαγραφεί οριστικά. Αυτή η ενέργεια δεν μπορεί να αναιρεθεί.",
  "This item will be permanently deleted along with its stock history. This action cannot be undone.":
    "Το είδος θα διαγραφεί οριστικά μαζί με το ιστορικό αποθεμάτων. Αυτή η ενέργεια δεν μπορεί να αναιρεθεί.",
  "This category will be permanently deleted. Items in this category won't be affected.":
    "Η κατηγορία θα διαγραφεί οριστικά. Τα είδη σε αυτήν την κατηγορία δεν θα επηρεαστούν.",
  "This customer and their history will be permanently deleted. This action cannot be undone.":
    "Ο πελάτης και το ιστορικό του θα διαγραφούν οριστικά. Αυτή η ενέργεια δεν μπορεί να αναιρεθεί.",
  "This booking will be permanently deleted. This action cannot be undone.":
    "Η κράτηση θα διαγραφεί οριστικά. Αυτή η ενέργεια δεν μπορεί να αναιρεθεί.",
  "This passkey will be permanently removed. You won't be able to use it to sign in.":
    "Το κλειδί πρόσβασης θα αφαιρεθεί οριστικά. Δεν θα μπορείτε να το χρησιμοποιήσετε για σύνδεση.",
  "Couldn't download": "Αδυναμία λήψης",
  "Couldn't disconnect": "Αδυναμία αποσύνδεσης",
  "Are you sure you want to delete this supplier? This action cannot be undone.":
    "Είστε σίγουροι ότι θέλετε να διαγράψετε αυτόν τον προμηθευτή; Αυτή η ενέργεια δεν μπορεί να αναιρεθεί.",
  "This action cannot be undone. The bill will be permanently deleted.":
    "Αυτή η ενέργεια δεν μπορεί να αναιρεθεί. Ο λογαριασμός θα διαγραφεί μόνιμα.",
  "This action cannot be undone. The supplier will be permanently deleted.":
    "Αυτή η ενέργεια δεν μπορεί να αναιρεθεί. Ο προμηθευτής θα διαγραφεί μόνιμα.",
  "This action cannot be undone. The sale record will be permanently deleted.":
    "Αυτή η ενέργεια δεν μπορεί να αναιρεθεί. Η καταχώρηση θα διαγραφεί μόνιμα.",

  // Data Backup & Restore
  "Data Management": "Διαχείριση Δεδομένων",
  "Backup and restore your store data":
    "Δημιουργήστε αντίγραφα ασφαλείας και επαναφέρετε τα δεδομένα του καταστήματός σας",
  Export: "Εξαγωγή",
  "Export Data": "Εξαγωγή Δεδομένων",
  "Export all store data to a backup file":
    "Εξαγωγή όλων των δεδομένων του καταστήματος σε ένα αρχείο αντιγράφου ασφαλείας",
  Import: "Εισαγωγή",
  "Import Data": "Εισαγωγή Δεδομένων",
  "Import backup file and restore store data":
    "Εισαγωγή αρχείου αντιγράφου ασφαλείας και επαναφορά δεδομένων καταστήματος",
  "Delete All Data": "Διαγραφή Όλων των Δεδομένων",
  "Delete all store data permanently":
    "Διαγράψτε όλα τα δεδομένα του καταστήματος μόνιμα",
  "Export all store data to a password-protected backup file":
    "Εξαγωγή όλων των δεδομένων σε αρχείο αντιγράφου με κωδικό",
  "Add data from a backup file — existing records are kept":
    "Προσθήκη δεδομένων από αρχείο αντιγράφου — οι υπάρχουσες εγγραφές διατηρούνται",
  "Set a password — the backup file is encrypted and can only be imported with it.":
    "Ορίστε κωδικό — το αρχείο κρυπτογραφείται και εισάγεται μόνο με αυτόν.",
  Password: "Κωδικός",
  "Download backup": "Λήψη αντιγράφου",
  "Password too short": "Ο κωδικός είναι πολύ σύντομος",
  "Use at least 6 characters": "Χρησιμοποιήστε τουλάχιστον 6 χαρακτήρες",
  "Passwords don't match": "Οι κωδικοί δεν ταιριάζουν",
  "Your encrypted backup file (.lmkorvin) has been downloaded. Keep the password safe — it can't be recovered.":
    "Το κρυπτογραφημένο αρχείο (.lmkorvin) λήφθηκε. Φυλάξτε τον κωδικό — δεν ανακτάται.",
  "Select an encrypted backup file (.lmkorvin) and its password":
    "Επιλέξτε κρυπτογραφημένο αρχείο (.lmkorvin) και τον κωδικό του",
  "Select a backup file": "Επιλέξτε αρχείο αντιγράφου",
  "Enter the backup's password": "Εισαγάγετε τον κωδικό του αντιγράφου",
  "Click to choose a file": "Κάντε κλικ για επιλογή αρχείου",
  "Couldn't read backup": "Δεν ήταν δυνατή η ανάγνωση του αντιγράφου",
  Continue: "Συνέχεια",
  "Review what will be imported": "Ελέγξτε τι θα εισαχθεί",
  "Already present": "Υπάρχουν ήδη",
  Conflicts: "Διενέξεις",
  "Resolve conflicts": "Επίλυση διενέξεων",
  "Set all:": "Ορισμός όλων:",
  "Keep existing": "Διατήρηση υπάρχοντος",
  "Use imported": "Χρήση εισαγόμενου",
  "Keep both": "Διατήρηση και των δύο",
  "No conflicts — everything can be imported safely.":
    "Καμία διένεξη — όλα μπορούν να εισαχθούν με ασφάλεια.",
  "{added} added · {replaced} replaced · {copied} copied · {skipped} skipped":
    "{added} προστέθηκαν · {replaced} αντικαταστάθηκαν · {copied} αντιγράφηκαν · {skipped} παραλείφθηκαν",
  "Delete Organization": "Διαγραφή Οργανισμού",
  "Delete this organization and all associated data permanently":
    "Διαγράψτε αυτόν τον οργανισμό και όλα τα σχετιζόμενα δεδομένα μόνιμα",
  "Exporting data...": "Εξαγωγή δεδομένων...",
  "Please wait while we prepare your backup":
    "Παρακαλώ περιμένετε ενώ προετοιμάζουμε το αντίγραφό σας",
  "Data exported successfully": "Τα δεδομένα εξήχθησαν με επιτυχία",
  "Your store data has been saved to a backup file (.lmkorvin)":
    "Τα δεδομένα του καταστήματός σας έχουν αποθηκευθεί σε ένα αρχείο αντιγράφου ασφαλείας (.lmkorvin)",
  "Failed to export data": "Αποτυχία εξαγωγής δεδομένων",
  "Importing data...": "Εισαγωγή δεδομένων...",
  "Please wait while we restore your backup":
    "Παρακαλώ περιμένετε ενώ επαναφέρουμε το αντίγραφό σας",
  "Data imported successfully": "Τα δεδομένα εισήχθησαν με επιτυχία",
  "Deleting data...": "Διαγραφή δεδομένων...",
  "All store data has been restored":
    "Όλα τα δεδομένα του καταστήματος έχουν επαναφερθεί",
  "Failed to import data": "Αποτυχία εισαγωγής δεδομένων",
  "Select a backup file (.lmkorvin) to restore":
    "Επιλέξτε ένα αρχείο αντιγράφου ασφαλείας (.lmkorvin) για επαναφορά",
  "Drop file here or click to browse":
    "Αποθέστε το αρχείο εδώ ή κάντε κλικ για περιήγηση",
  "Select backup file": "Επιλέξτε αρχείο αντιγράφου ασφαλείας",
  "Confirm Delete All Data": "Επιβεβαίωση Διαγραφής Όλων των Δεδομένων",
  "Confirm Delete Organization": "Επιβεβαίωση Διαγραφής Οργανισμού",
  "This will permanently delete all bills, suppliers, and sales data":
    "Αυτό θα διαγράψει μόνιμα όλα τα δεδομένα λογαριασμών, προμηθευτών και πωλήσεων",
  "This permanently deletes ALL of this organization's data — customers, products & services, inventory, sales, invoices, vehicles, appointments, and everything else. Your organization settings are kept.":
    "Διαγράφει οριστικά ΟΛΑ τα δεδομένα αυτού του οργανισμού — πελάτες, προϊόντα & υπηρεσίες, αποθήκη, πωλήσεις, τιμολόγια, οχήματα, ραντεβού και όλα τα υπόλοιπα. Οι ρυθμίσεις του οργανισμού διατηρούνται.",
  "This will permanently delete the organization, its members, invitations, and all associated business data":
    "Αυτό θα διαγράψει μόνιμα τον οργανισμό, τα μέλη του, τις προσκλήσεις και όλα τα σχετιζόμενα επιχειρησιακά δεδομένα",
  "This action is not reversible without a backup":
    "Αυτή η ενέργεια δεν είναι αναστρέψιμη χωρίς αντίγραφο ασφαλείας",
  "Delete Only": "Διαγραφή Μόνο",
  "Download Backup": "Λήψη Αντιγράγου",
  "Delete & Download Backup": "Διαγραφή & Λήψη Αντιγράφου",
  "Deleting all data...": "Διαγραφή όλων των δεδομένων...",
  "Creating backup before deletion...":
    "Δημιουργία αντιγράφου πριν από τη διαγραφή...",
  "Creating backup before organization deletion...":
    "Δημιουργία αντιγράφου πριν από τη διαγραφή του οργανισμού...",
  "Please wait while we secure your data":
    "Παρακαλώ περιμένετε ενώ ασφαλίζουμε τα δεδομένα σας",
  "Creating backup before restoration...":
    "Δημιουργία αντιγράφου πριν από την επαναφορά...",
  "Please wait while we backup your current data":
    "Παρακαλώ περιμένετε ενώ δημιουργούμε αντίγραφο των τρέχοντων δεδομένων σας",
  "All data deleted": "Όλα τα δεδομένα διαγράφηκαν",
  "Your store data has been deleted permanently":
    "Τα δεδομένα του καταστήματός σας έχουν διαγραφεί μόνιμα",
  "Organization deleted": "Ο οργανισμός διαγράφηκε",
  "The organization and all associated data have been deleted permanently":
    "Ο οργανισμός και όλα τα σχετιζόμενα δεδομένα έχουν διαγραφεί μόνιμα",
  "I understand this action is permanent and cannot be undone without a backup":
    "Κατανοώ ότι αυτή η ενέργεια είναι μόνιμη και δεν μπορεί να αναιρεθεί χωρίς αντίγραφο ασφαλείας",
  "I have backed up my data":
    "Έχω δημιουργήσει αντίγραφο ασφαλείας των δεδομένων μου",
  "Backup downloaded": "Αντίγραφο λήφθη",
  "Your backup has been saved and is also available on the server":
    "Το αντίγραφό σας έχει αποθηκευτεί και είναι διαθέσιμο και στον διακομιστή",
  "Failed to delete data": "Αποτυχία διαγραφής δεδομένων",
  "Failed to delete organization": "Αποτυχία διαγραφής οργανισμού",
  "Invalid backup file": "Άκυρο αρχείο αντιγράφου ασφαλείας",
  "The file must be a valid backup file (.lmkorvin)":
    "Το αρχείο πρέπει να είναι ένα έγκυρο αρχείο αντιγράφου ασφαλείας (.lmkorvin)",
  "File too large": "Το αρχείο είναι πολύ μεγάλο",
  "The backup file must be smaller than 40MB":
    "Το αρχείο αντιγράφου ασφαλείας πρέπει να είναι μικρότερο από 40MB",

  // Validation error messages
  "Supplier name is required": "Το όνομα προμηθευτή είναι υποχρεωτικό",
  "Supplier name must be at least 2 characters":
    "Το όνομα προμηθευτή πρέπει να είναι τουλάχιστον 2 χαρακτήρες",
  "Supplier name must not exceed 100 characters":
    "Το όνομα προμηθευτή δεν πρέπει να υπερβαίνει τους 100 χαρακτήρες",
  "Tax ID is required": "Ο αριθμός ΑΦΜ είναι υποχρεωτικός",
  "Tax ID must be exactly 9 digits":
    "Ο αριθμός ΑΦΜ πρέπει να είναι ακριβώς 9 ψηφία",
  "Tax ID must be at least 6 characters":
    "Ο αριθμός ΑΦΜ πρέπει να είναι τουλάχιστον 6 χαρακτήρες",
  "Tax ID must not exceed 30 characters":
    "Ο αριθμός ΑΦΜ δεν πρέπει να υπερβαίνει τους 30 χαρακτήρες",
  "Invalid Tax ID format. Supports international formats (Greece, EU, USA, Australia, etc.)":
    "Μη έγκυρη μορφή ΑΦΜ. Υποστηρίζει διεθνή μορφές (Ελλάδα, ΕΕ, ΗΠΑ, Αυστραλία, κ.λπ.)",
  "Phone number must be exactly 10 digits or empty":
    "Ο αριθμός τηλεφώνου πρέπει να είναι ακριβώς 10 ψηφία ή κενό",
  "Email must be valid or empty": "Το email πρέπει να είναι έγκυρο ή κενό",
  "Supplier ID is required": "Το ID προμηθευτή είναι υποχρεωτικό",
  "Bill date is required": "Η ημερομηνία λογαριασμού είναι υποχρεωτική",
  "Bill date must be a valid ISO date":
    "Η ημερομηνία λογαριασμού πρέπει να είναι έγκυρη",
  "Bill amount is required": "Το ποσό λογαριασμού είναι υποχρεωτικό",
  "Bill amount must be greater than 0":
    "Το ποσό λογαριασμού πρέπει να είναι μεγαλύτερο από 0",
  "Bill amount must not exceed 999,999.99 euros":
    "Το ποσό λογαριασμού δεν πρέπει να υπερβαίνει τα 999.999,99 ευρώ",
  "Paid amount must be greater than 0 for partially paid or paid status":
    "Το πληρωμένο ποσό πρέπει να είναι μεγαλύτερο από 0 για μερικώς πληρωμένο ή πληρωμένο",
  "Paid amount cannot be greater than the bill amount":
    "Το πληρωμένο ποσό δεν μπορεί να είναι μεγαλύτερο από το ποσό λογαριασμού",
  "Paid amount must be less than the bill amount for partially paid status":
    "Το πληρωμένο ποσό πρέπει να είναι λιγότερο από το ποσό λογαριασμού για μερικώς πληρωμένο",
  "Paid amount must equal the bill amount for paid status":
    "Το πληρωμένο ποσό πρέπει να ισούται με το ποσό λογαριασμού για πληρωμένο",
  "Bill status is required": "Η κατάσταση λογαριασμού είναι υποχρεωτική",
  "Sale date is required": "Η ημερομηνία πώλησης είναι υποχρεωτική",
  "Sale date must be a valid ISO date":
    "Η ημερομηνία πώλησης πρέπει να είναι έγκυρη",
  "POS amount is required": "Το ποσό POS είναι υποχρεωτικό",
  "POS amount must be greater than or equal to 0":
    "Το ποσό POS πρέπει να είναι μεγαλύτερο ή ίσο με 0",
  "POS amount must not exceed 999,999.99 euros":
    "Το ποσό POS δεν πρέπει να υπερβαίνει τα 999.999,99 ευρώ",
  "Cash amount is required": "Το ποσό μετρητών είναι υποχρεωτικό",
  "Cash amount must be greater than or equal to 0":
    "Το ποσό μετρητών πρέπει να είναι μεγαλύτερο ή ίσο με 0",
  "Cash amount must not exceed 999,999.99 euros":
    "Το ποσό μετρητών δεν πρέπει να υπερβαίνει τα 999.999,99 ευρώ",
  "Register amount is required": "Το ποσό ταμείου είναι υποχρεωτικό",
  "Register amount must be greater than or equal to 0":
    "Το ποσό ταμείου πρέπει να είναι μεγαλύτερο ή ίσο με 0",
  "Register amount must not exceed 999,999.99 euros":
    "Το ποσό ταμείου δεν πρέπει να υπερβαίνει τα 999.999,99 ευρώ",

  // Welcome & Greetings
  "Good morning": "Καλημέρα",
  "Good afternoon": "Καλησπέρα",
  "Good evening": "Καλησπέρα",

  // Services
  Services: "Υπηρεσίες",
  Operations: "Λειτουργίες",
  "All Services": "Όλες οι Υπηρεσίες",
  "Explore upcoming features and services":
    "Εξερευνήστε επερχόμενες λειτουργίες και υπηρεσίες",
  "Explore Services": "Εξερεύνηση Υπηρεσιών",
  "View Details": "Προβολή Λεπτομερειών",
  "Coming Soon": "Σύντομα",
  "More features are being developed": "Περισσότερες λειτουργίες αναπτύσσονται",
  "Under Development": "Υπό Ανάπτυξη",
  "This feature is currently being developed and will be available soon":
    "Αυτή η λειτουργία αναπτύσσεται αυτή τη στιγμή και θα είναι διαθέσιμη σύντομα",
  "Expected release: Coming updates":
    "Αναμενόμενη κυκλοφορία: Επερχόμενες ενημερώσεις",
  "Pin operation to sidebar": "Καρφίτσωμα λειτουργίας στην πλαϊνή μπάρα",
  "Unpin operation from sidebar":
    "Ξεκαρφίτσωμα λειτουργίας από την πλαϊνή μπάρα",
  "Star operations to pin them here.":
    "Προσθέστε αστέρι στις λειτουργίες για να καρφιτσωθούν εδώ.",

  // Accommodation
  Accommodation: "Καταλύματα",
  "Manage Airbnb/Booking.com bookings and tax submissions":
    "Διαχείριση κρατήσεων Airbnb/Booking.com και υποβολής φόρων",
  "Total Bookings": "Σύνολο Κρατήσεων",
  "Pending Tax Submissions": "Εκκρεμείς Υποβολές Φόρου",
  "Environment Tax": "Φόρος Διαμονής",
  Bookings: "Κρατήσεις",
  "View and manage your accommodation bookings":
    "Δείτε και διαχειριστείτε τις κρατήσεις καταλύματός σας",
  Platform: "Πλατφόρμα",
  Airbnb: "Airbnb",
  "Booking.com": "Booking.com",
  VRBO: "VRBO",
  "Guest Name": "Όνομα Επισκέπτη",
  "Check-in": "Άφιξη",
  "Check-out": "Αναχώρηση",
  Nights: "Διανυκτερεύσεις",
  // Amount: "Ποσό", // Already defined
  // removed duplicate: Tax
  // Status: "Κατάσταση", // Already defined
  // Actions: "Ενέργειες", // Already defined
  Confirmed: "Επιβεβαιωμένη",
  Active: "Ενεργό",
  Pending: "Εκκρεμή",
  Completed: "Ολοκληρωμένα",
  "Move to Active": "Μεταφορά σε Ενεργό",
  "Move to Pending": "Μετακίνηση στα Εκκρεμή",
  "Income Submitted": "Τα Έσοδα Υποβλήθηκαν",
  "Tax Submitted": "Ο Φόρος Υποβλήθηκε",
  Cancelled: "Ακυρωμένη",
  "Submit Tax": "Υποβολή Φόρου",
  "Booking Actions": "Ενέργειες Κράτησης",
  Downloading: "Λήψη",
  Guest: "Επισκέπτης",
  "Net Earnings": "Καθαρά Έσοδα",
  "Submit to myDATA": "Υποβολή στο myDATA",
  "Submit Earnings to myDATA": "Υποβολή Εσόδων στο myDATA",
  "Submit Tax to myDATA": "Υποβολή Φόρου στο myDATA",
  "Submit Income to myDATA": "Υποβολή Εσόδων στο myDATA",
  Submitted: "Υποβλήθηκε",
  "Not Submitted": "Μη Υποβληθέν",
  "All Months": "Όλοι οι Μήνες",
  "Last Month": "Προηγούμενος Μήνας",
  "Last 3 Months": "Τελευταίοι 3 Μήνες",
  "Total Revenue": "Συνολικά Έσοδα",
  "Total Amount": "Συνολικό Ποσό",
  Property: "Ακίνητο",
  "Try adjusting your search query": "Δοκιμάστε να αλλάξετε την αναζήτηση",
  "Download Tax Receipt": "Λήψη Απόδειξης Φόρου",

  // Booking Details & Financial Fields (Greek)
  "Listing Name": "Όνομα Καταχώρησης",
  "Property Name": "Όνομα Ακινήτου",
  "Booking ID": "Κωδικός Κράτησης",
  "Confirmation Code": "Κωδικός Επιβεβαίωσης",
  "Guest Tax ID": "ΑΦΜ Επισκέπτη",
  "Guest VAT Number": "ΑΦΜ Επισκέπτη",
  "Total Paid by Guest": "Συνολικό Ποσό Επισκέπτη",
  "Guest Service Fee": "Προμήθεια Επισκέπτη",
  "Host Service Fee": "Προμήθεια Οικοδεσπότη",
  "Host Earnings": "Κέρδη Οικοδεσπότη",
  "Gross Revenue": "Ακαθάριστα Έσοδα",
  "Room Price": "Τιμή Δωματίου",
  "Net Amount": "Καθαρό Ποσό",
  "Add Booking": "Προσθήκη Κράτησης",
  "Edit Booking": "Επεξεργασία Κράτησης",
  "Update booking details": "Ενημέρωση λεπτομερειών κράτησης",
  "Add a new booking to your accommodation service":
    "Προσθήκη νέας κράτησης στην υπηρεσία καταλυμάτων σας",
  "Delete Booking": "Διαγραφή Κράτησης",
  "Save Booking": "Αποθήκευση Κράτησης",
  "Update Booking": "Ενημέρωση Κράτησης",
  "Booking saved": "Η κράτηση αποθηκεύτηκε",
  "Booking updated": "Η κράτηση ενημερώθηκε",
  "Booking deleted": "Η κράτηση διαγράφηκε",
  "The booking has been saved successfully.":
    "Η κράτηση έχει αποθηκευτεί με επιτυχία.",
  "The booking has been updated successfully.":
    "Η κράτηση έχει ενημερωθεί με επιτυχία.",
  "The booking has been removed successfully.":
    "Η κράτηση έχει αφαιρεθεί με επιτυχία.",
  "Customer, catalog, and sales records will sync automatically.":
    "Οι εγγραφές πελάτη, καταλόγου και πωλήσεων θα συγχρονιστούν αυτόματα.",
  "Are you sure you want to delete this booking?":
    "Είστε σίγουροι ότι θέλετε να διαγράψετε αυτή την κράτηση;",
  "Failed to save booking. Please try again.":
    "Αποτυχία αποθήκευσης κράτησης. Παρακαλώ προσπαθήστε ξανά.",
  "Failed to delete booking. Please try again.":
    "Αποτυχία διαγραφής κράτησης. Παρακαλώ προσπαθήστε ξανά.",
  "Search bookings (guest, listing, booking ID, dates, etc.)":
    "Αναζήτηση κρατήσεων (επισκέπτης, κατάλυμα, κωδικός, ημερομηνίες, κλπ.)",
  "Search bookings (public ID, guest, listing, platform refs, dates, etc.)":
    "Αναζήτηση κρατήσεων (δημόσιο ID, επισκέπτης, κατάλυμα, κωδικοί πλατφόρμας, ημερομηνίες, κλπ.)",
  "No bookings found. Add your first booking to get started.":
    "Δεν βρέθηκαν κρατήσεις. Προσθέστε την πρώτη σας κράτηση για να ξεκινήσετε.",
  "No bookings match your search.":
    "Δεν υπάρχουν κρατήσεις που ταιριάζουν με την αναζήτησή σας.",
  "Recent Bookings": "Πρόσφατες Κρατήσεις",
  "View All Bookings": "Προβολή Όλων των Κρατήσεων",
  "Enter listing name": "Εισάγετε όνομα καταχώρησης",
  "Enter booking ID": "Εισάγετε κωδικό κράτησης",
  "Enter guest name": "Εισάγετε όνομα επισκέπτη",
  "Enter guest tax ID (default: 000000000)":
    "Εισάγετε ΑΦΜ επισκέπτη (προεπιλογή: 000000000)",
  "Select check-in date": "Επιλέξτε ημερομηνία άφιξης",
  "Select check-out date": "Επιλέξτε ημερομηνία αναχώρησης",
  "Enter number of nights": "Εισάγετε αριθμό διανυκτερεύσεων",
  "Enter number of guests": "Εισάγετε αριθμό επισκεπτών",
  "Enter total amount": "Εισάγετε συνολικό ποσό",
  "Enter environment tax amount": "Εισάγετε ποσό φόρου διαμονής",
  "Enter guest service fee": "Εισάγετε προμήθεια επισκέπτη",
  "Enter host service fee": "Εισάγετε προμήθεια οικοδεσπότη",
  "Enter gross revenue": "Εισάγετε ακαθάριστα έσοδα",
  "Enter host earnings": "Εισάγετε κέρδη οικοδεσπότη",

  // Customer Management - Greek Translations
  "Customer Management": "Διαχείριση Πελατών",
  "Customer Service": "Υπηρεσία Πελατών",
  Customers: "Πελάτες",
  "Track and manage customer information":
    "Παρακολούθηση και διαχείριση πληροφοριών πελατών",
  "Working Personnel": "Εργαζόμενο Προσωπικό",
  "Manage workforce records, official titles and compliance":
    "Διαχείριση μητρώου προσωπικού, επίσημων τίτλων και συμμόρφωσης",
  "Manage active personnel and workforce compliance":
    "Διαχείριση ενεργού προσωπικού και εργασιακής συμμόρφωσης",
  "Personnel directory, official ESCO titles, employment details, and compliance-ready records.":
    "Κατάλογος προσωπικού, επίσημοι τίτλοι ESCO, στοιχεία απασχόλησης και έτοιμες εγγραφές συμμόρφωσης.",
  "Create your organization first to start managing personnel records.":
    "Δημιουργήστε πρώτα τον οργανισμό σας για να διαχειριστείτε εγγραφές προσωπικού.",
  Personnel: "Προσωπικό",
  "Add Personnel": "Προσθήκη Προσωπικού",
  "Edit Personnel": "Επεξεργασία Προσωπικού",
  "Delete Personnel": "Διαγραφή Προσωπικού",
  "Total Personnel": "Σύνολο Προσωπικού",
  "Active Personnel": "Ενεργό Προσωπικό",
  "On Leave": "Σε Άδεια",
  Departments: "Τμήματα",
  "Ending Soon": "Λήγουν Σύντομα",
  Directory: "Κατάλογος",
  Compliance: "Συμμόρφωση",
  "Personnel Directory": "Κατάλογος Προσωπικού",
  "Personnel Compliance": "Συμμόρφωση Προσωπικού",
  "Record Completeness": "Πληρότητα Εγγραφών",
  "No personnel yet": "Δεν υπάρχει ακόμη προσωπικό",
  "Add your first personnel record with an official ESCO title.":
    "Προσθέστε την πρώτη εγγραφή προσωπικού με επίσημο τίτλο ESCO.",
  "No personnel found": "Δεν βρέθηκε προσωπικό",
  "Adjust your search or filters.":
    "Προσαρμόστε την αναζήτηση ή τα φίλτρα σας.",
  "Search personnel": "Αναζήτηση προσωπικού",
  "All Employment": "Όλοι οι Τύποι Απασχόλησης",
  "Official job title library": "Βιβλιοθήκη επίσημων τίτλων",
  "Search ESCO official occupations and start a personnel record with the selected title.":
    "Αναζητήστε επίσημα επαγγέλματα ESCO και ξεκινήστε εγγραφή προσωπικού με τον επιλεγμένο τίτλο.",
  "Collapse job title library": "Σύμπτυξη βιβλιοθήκης τίτλων",
  "Expand job title library": "Ανάπτυξη βιβλιοθήκης τίτλων",
  "Search by title, ESCO code or ISCO group":
    "Αναζήτηση ανά τίτλο, κωδικό ESCO ή ομάδα ISCO",
  "No job titles match your search yet.":
    "Δεν ταιριάζει ακόμη κανένας τίτλος εργασίας με την αναζήτησή σας.",
  "job titles": "τίτλους εργασίας",
  "official occupations": "επίσημα επαγγέλματα",
  "ISCO group": "Ομάδα ISCO",
  "ISCO major group": "Κύρια ομάδα ISCO",
  "ESCO code": "Κωδικός ESCO",
  "No Tax ID": "Χωρίς ΑΦΜ",
  "Armed forces occupations": "Ένοπλες δυνάμεις",
  Managers: "Διευθυντές",
  Professionals: "Επαγγελματίες",
  "Technicians and associate professionals":
    "Τεχνικοί και ασκούντες συναφή επαγγέλματα",
  "Clerical support workers": "Υπάλληλοι γραφείου",
  "Service and sales workers":
    "Απασχολούμενοι στην παροχή υπηρεσιών και πωλητές",
  "Skilled agricultural, forestry and fishery workers":
    "Ειδικευμένοι γεωργοί, δασοκόμοι και αλιείς",
  "Craft and related trades workers":
    "Τεχνίτες και ασκούντες συναφή επαγγέλματα",
  "Plant and machine operators and assemblers":
    "Χειριστές βιομηχανικών εγκαταστάσεων, μηχανημάτων και συναρμολογητές",
  "Elementary occupations": "Ανειδίκευτοι εργάτες",
  "Official Title": "Επίσημος Τίτλος",
  "Select official ESCO title": "Επιλογή επίσημου τίτλου ESCO",
  "Search ESCO title, code, or ISCO group":
    "Αναζήτηση τίτλου ESCO, κωδικού ή ομάδας ISCO",
  "No official title found": "Δεν βρέθηκε επίσημος τίτλος",
  "Clear title": "Καθαρισμός τίτλου",
  "Preferred Name": "Προτιμώμενο Όνομα",
  Employment: "Απασχόληση",
  "Employment Type": "Τύπος Απασχόλησης",
  "Personnel Status": "Κατάσταση Προσωπικού",
  Department: "Τμήμα",
  "Work Location": "Τοποθεσία Εργασίας",
  "Start Date": "Ημερομηνία Έναρξης",
  "End Date": "Ημερομηνία Λήξης",
  "Weekly Hours": "Εβδομαδιαίες Ώρες",
  "Pay Type": "Τύπος Αμοιβής",
  "Salary Amount": "Ποσό Μισθού",
  "Hourly Rate": "Ωριαία Αμοιβή",
  "Social Insurance Number": "Αριθμός Κοινωνικής Ασφάλισης",
  "Emergency Contact": "Επαφή Έκτακτης Ανάγκης",
  "Emergency Phone": "Τηλέφωνο Έκτακτης Ανάγκης",
  Dates: "Ημερομηνίες",
  Ends: "Λήγει",
  "Not Set": "Μη Ορισμένο",
  "No location": "Χωρίς τοποθεσία",
  "No contact": "Χωρίς επικοινωνία",
  "Missing Tax ID": "Λείπει ΑΦΜ",
  "Missing Social Insurance": "Λείπει κοινωνική ασφάλιση",
  "Missing Emergency Contact": "Λείπει επαφή έκτακτης ανάγκης",
  "Personnel record updated successfully":
    "Η εγγραφή προσωπικού ενημερώθηκε με επιτυχία",
  "Personnel record added successfully":
    "Η εγγραφή προσωπικού προστέθηκε με επιτυχία",
  "Failed to update personnel record":
    "Αποτυχία ενημέρωσης εγγραφής προσωπικού",
  "Failed to add personnel record": "Αποτυχία προσθήκης εγγραφής προσωπικού",
  "Personnel removed": "Το προσωπικό αφαιρέθηκε",
  "The personnel record has been removed.":
    "Η εγγραφή προσωπικού έχει αφαιρεθεί.",
  "Couldn't delete record": "Δεν ήταν δυνατή η διαγραφή εγγραφής",
  "Failed to delete personnel record": "Αποτυχία διαγραφής εγγραφής προσωπικού",
  "Are you sure you want to delete this personnel record?":
    "Είστε βέβαιοι ότι θέλετε να διαγράψετε αυτή την εγγραφή προσωπικού;",
  full_time: "Πλήρης απασχόληση",
  part_time: "Μερική απασχόληση",
  seasonal: "Εποχική απασχόληση",
  contractor: "Συνεργάτης",
  temporary: "Προσωρινή απασχόληση",
  intern: "Πρακτική άσκηση",
  active: "Ενεργό",
  on_leave: "Σε άδεια",
  offboarded: "Αποχωρημένο",
  salary: "Μισθός",
  hourly: "Ωριαία",
  contract: "Σύμβαση",
  "Build and maintain strong customer relationships":
    "Δημιουργήστε και διατηρήστε ισχυρές σχέσεις με τους πελάτες",
  "Add Customer": "Προσθήκη Πελάτη",
  "Edit Customer": "Επεξεργασία Πελάτη",
  "Delete Customer": "Διαγραφή Πελάτη",
  "Customer Details": "Στοιχεία Πελάτη",
  "All Customers": "Όλοι οι Πελάτες",
  "Total Customers": "Σύνολο Πελατών",
  "New This Month": "Νέοι Αυτό τον Μήνα",
  "VIP Customers": "VIP Πελάτες",
  "Avg Purchase Value": "Μέση Αξία Αγοράς",
  "Customer Type": "Τύπος Πελάτη",
  Individual: "Ιδιώτης",
  Business: "Επιχείρηση",
  "Full Name": "Πλήρες Όνομα",
  "Company Name": "Επωνυμία Εταιρείας",
  "Tax ID (ΑΦΜ)": "ΑΦΜ",
  "Tax Office (Δ.Ο.Υ.)": "Δ.Ο.Υ.",
  "Customer Since": "Πελάτης από",
  "Last Purchase": "Τελευταία Αγορά",
  "Total Purchases": "Συνολικές Αγορές",
  "Total Visits": "Συνολικές Επισκέψεις",
  "Average Purchase": "Μέση Αγορά",
  "Customer Segment": "Κατηγορία Πελάτη",
  "Customers with fewer than {{visits}} visits and total purchases up to {{amount}}.":
    "Πελάτες με λιγότερες από {{visits}} επισκέψεις και συνολικές αγορές έως {{amount}}.",
  "Customers with at least {{visits}} visits while total purchases stay at or below {{amount}}.":
    "Πελάτες με τουλάχιστον {{visits}} επισκέψεις, όσο οι συνολικές αγορές παραμένουν έως {{amount}}.",
  "Customers with more than {{amount}} in total purchases.":
    "Πελάτες με περισσότερα από {{amount}} σε συνολικές αγορές.",
  "Shown for customers already marked inactive. This label is not assigned by the current automatic sales rules.":
    "Εμφανίζεται για πελάτες που έχουν ήδη σημειωθεί ως ανενεργοί. Αυτή η ετικέτα δεν αποδίδεται από τους τρέχοντες αυτόματους κανόνες πωλήσεων.",
  Type: "Τύπος",
  Contact: "Επικοινωνία",
  Segment: "Κατηγορία",
  "Postal Code": "Ταχυδρομικός Κώδικας",
  City: "Πόλη",
  Address: "Διεύθυνση",
  Country: "Χώρα",
  "Select a country": "Επιλέξτε χώρα",
  "Search country": "Αναζήτηση χώρας",
  "No country found": "Δεν βρέθηκε χώρα",
  "Clear country": "Καθαρισμός χώρας",
  New: "Νέος",
  Regular: "Τακτικός",
  VIP: "VIP",
  Inactive: "Ανενεργός",
  "Marketing Consent": "Συγκατάθεση Μάρκετινγκ",
  "Preferred Contact Method": "Προτιμώμενη Επικοινωνία",
  SMS: "SMS",
  "Basic Info": "Βασικά Στοιχεία",
  "Contact Details": "Στοιχεία Επικοινωνίας",
  Preferences: "Προτιμήσεις",
  "Customer name is required": "Το όνομα πελάτη είναι υποχρεωτικό",
  "Customer added successfully": "Ο πελάτης προστέθηκε με επιτυχία",
  "Customer updated successfully": "Ο πελάτης ενημερώθηκε με επιτυχία",
  "Customer deleted successfully": "Ο πελάτης διαγράφηκε με επιτυχία",
  "Failed to add customer": "Αποτυχία προσθήκης πελάτη",
  "Failed to update customer": "Αποτυχία ενημέρωσης πελάτη",
  "Failed to delete customer": "Αποτυχία διαγραφής πελάτη",
  "Failed to load customers. Please try again.":
    "Αποτυχία φόρτωσης πελατών. Παρακαλώ δοκιμάστε ξανά.",
  "Loading customers...": "Φόρτωση πελατών...",
  "Search customers (name, email, phone, tax ID)...":
    "Αναζήτηση πελατών (όνομα, email, τηλέφωνο, ΑΦΜ)...",
  "Search customers (public ID, name, email, phone, tax ID)...":
    "Αναζήτηση πελατών (δημόσιο ID, όνομα, email, τηλέφωνο, ΑΦΜ)...",
  "All Segments": "Όλες οι Κατηγορίες",
  "All Types": "Όλοι οι Τύποι",
  "All Ratings": "Όλες οι Αξιολογήσεις",
  Stars: "Αστέρια",
  "No Rating": "Χωρίς Αξιολόγηση",
  "No customers found matching your filters":
    "Δεν βρέθηκαν πελάτες που ταιριάζουν με τα φίλτρα σας",
  "No customers yet. Add your first customer to get started.":
    "Δεν υπάρχουν ακόμα πελάτες. Προσθέστε τον πρώτο σας πελάτη για να ξεκινήσετε.",
  "Update customer information": "Ενημέρωση στοιχείων πελάτη",
  "Add a new customer to your database":
    "Προσθέστε έναν νέο πελάτη στη βάση δεδομένων σας",
  "Enter customer name": "Εισάγετε όνομα πελάτη",
  "Enter company name": "Εισάγετε επωνυμία εταιρείας",
  "Enter tax ID": "Εισάγετε ΑΦΜ",
  "Enter tax office": "Εισάγετε Δ.Ο.Υ.",
  "Enter email address": "Εισάγετε διεύθυνση email",
  "Enter phone number": "Εισάγετε αριθμό τηλεφώνου",
  "Enter street address": "Εισάγετε διεύθυνση",
  "Enter city": "Εισάγετε πόλη",
  "Enter postal code": "Εισάγετε ταχυδρομικό κώδικα",
  "Enter country": "Εισάγετε χώρα",
  "Enter any additional notes about this customer":
    "Εισάγετε τυχόν πρόσθετες σημειώσεις για αυτόν τον πελάτη",
  "Saving...": "Αποθήκευση...",
  "Dismiss all": "Απόρριψη όλων",
  "Update Customer": "Ενημέρωση Πελάτη",
  "Update Vehicle": "Ενημέρωση Οχήματος",
  "Update Appointment": "Ενημέρωση Ραντεβού",
  "Update Rental": "Ενημέρωση Ενοικίασης",
  "Update Repair Order": "Ενημέρωση Εντολής Επισκευής",
  "Update Listing": "Ενημέρωση Αγγελίας",
  "Update Event": "Ενημέρωση Γεγονότος",
  "Update Bill": "Ενημέρωση Λογαριασμού",
  "Update Category": "Ενημέρωση Κατηγορίας",
  "Update Personnel": "Ενημέρωση Προσωπικού",
  "Update Purchase Order": "Ενημέρωση Παραγγελίας",
  "Update Sale": "Ενημέρωση Καταχώρησης",
  "Update Register Closure": "Ενημέρωση Κλεισίματος Ταμείου",
  "Add Register Closure": "Νέο Κλείσιμο Ταμείου",
  "Add Catalog Item": "Προσθήκη Προϊόντος Καταλόγου",
  "Update Catalog Item": "Ενημέρωση Προϊόντος Καταλόγου",
  "Edit customer": "Επεξεργασία πελάτη",
  "Delete customer": "Διαγραφή πελάτη",
  customer: "πελάτης",
  customers: "πελάτες",
  Showing: "Εμφάνιση",
  of: "από",
  "Purchase History": "Ιστορικό Αγορών",
  "No purchase history found for this customer":
    "Δεν βρέθηκε ιστορικό αγορών για αυτόν τον πελάτη",
  "Sales will appear here once linked to this customer":
    "Οι πωλήσεις θα εμφανιστούν εδώ όταν συνδεθούν με αυτόν τον πελάτη",
  "Total purchase value": "Συνολική αξία αγορών",
  purchase: "αγορά",
  purchases: "αγορές",
  Customer: "Πελάτης",
  Optional: "Προαιρετικό",
  "Select customer or leave blank": "Επιλέξτε πελάτη ή αφήστε κενό",
  "No customer (anonymous sale)": "Χωρίς πελάτη (ανώνυμη πώληση)",
  Anonymous: "Ανώνυμος",
  "Not recorded": "Δεν έχει καταγραφεί",
  "Customer geography": "Γεωγραφία πελάτη",
  "Unknown market": "Άγνωστη αγορά",
  "Location pending": "Εκκρεμεί τοποθεσία",
  "Open workspace": "Άνοιγμα χώρου εργασίας",
  "Independent account": "Ανεξάρτητος λογαριασμός",
  "No contact details yet": "Δεν υπάρχουν ακόμη στοιχεία επικοινωνίας",
  Visits: "Επισκέψεις",
  "Customer since": "Πελάτης από",
  "Loading customer workspace...": "Φόρτωση χώρου εργασίας πελάτη...",
  "No customer found": "Δεν βρέθηκε πελάτης",
  "This customer record could not be located.":
    "Δεν ήταν δυνατός ο εντοπισμός αυτής της εγγραφής πελάτη.",
  "Back to customers": "Επιστροφή στους πελάτες",
  "Sales rhythm": "Ρυθμός πωλήσεων",
  "A customer-level view of monthly sales performance.":
    "Μια εικόνα της μηνιαίας απόδοσης πωλήσεων ανά πελάτη.",
  "No recorded sales yet": "Δεν υπάρχουν ακόμη καταγεγραμμένες πωλήσεις",
  "Sales linked to this customer will start building the chart automatically.":
    "Οι πωλήσεις που συνδέονται με αυτόν τον πελάτη θα αρχίσουν να χτίζουν αυτόματα το γράφημα.",
  "Recent activity": "Πρόσφατη δραστηριότητα",
  "The most recent customer-linked transactions.":
    "Οι πιο πρόσφατες συναλλαγές που συνδέονται με τον πελάτη.",
  "Waiting for first sale": "Αναμονή για την πρώτη πώληση",
  "Once a sale is linked to this customer, activity will appear here.":
    "Μόλις μια πώληση συνδεθεί με αυτόν τον πελάτη, η δραστηριότητα θα εμφανιστεί εδώ.",
  "Business details": "Στοιχεία επιχείρησης",
  "Commercial identity and tax profile.":
    "Εμπορική ταυτότητα και φορολογικό προφίλ.",
  "Working channels for the team.": "Κανάλια εργασίας για την ομάδα.",
  "Context that helps the next teammate continue the conversation.":
    "Πλαίσιο που βοηθά τον επόμενο συνεργάτη να συνεχίσει τη συζήτηση.",
  "No internal notes yet": "Δεν υπάρχουν ακόμη εσωτερικές σημειώσεις",
  "Add preferences, reminders or context from the next customer interaction.":
    "Προσθέστε προτιμήσεις, υπενθυμίσεις ή πλαίσιο από την επόμενη αλληλεπίδραση με τον πελάτη.",
  "Add email, phone or location to make this customer easier to work with.":
    "Προσθέστε email, τηλέφωνο ή τοποθεσία για να είναι πιο εύκολη η διαχείριση αυτού του πελάτη.",
  Granted: "Δόθηκε",
  "Not granted": "Δεν δόθηκε",
  "Sort by": "Ταξινόμηση κατά",
  "Sort direction": "Κατεύθυνση ταξινόμησης",
  Ascending: "Αύξουσα",
  Descending: "Φθίνουσα",
  "Show as cards": "Εμφάνιση ως κάρτες",
  "Show as table": "Εμφάνιση ως πίνακας",
  History: "Ιστορικό",
  "Contact details": "Στοιχεία επικοινωνίας",
  "Address details": "Στοιχεία διεύθυνσης",
  "Address line 2": "Γραμμή διεύθυνσης 2",
  "Apartment, suite, unit, building": "Διαμέρισμα, σουίτα, μονάδα, κτίριο",
  "Edit address": "Επεξεργασία διεύθυνσης",
  "Clear address": "Καθαρισμός διεύθυνσης",
  "No address found": "Δεν βρέθηκε διεύθυνση",
  "Start typing an address": "Ξεκινήστε να πληκτρολογείτε μια διεύθυνση",
  "Select a valid address from the list":
    "Επιλέξτε μια έγκυρη διεύθυνση από τη λίστα",
  "Address autocomplete is unavailable right now":
    "Η αυτόματη συμπλήρωση διεύθυνσης δεν είναι διαθέσιμη αυτή τη στιγμή",
  "Couldn't load the selected address":
    "Δεν ήταν δυνατή η φόρτωση της επιλεγμένης διεύθυνσης",
  "Customer sales": "Πωλήσεις πελάτη",
  "Country preview unavailable": "Δεν είναι διαθέσιμη προεπισκόπηση χώρας",
  "Add a customer country to show the geographic view.":
    "Προσθέστε χώρα πελάτη για να εμφανιστεί η γεωγραφική προβολή.",
  "We couldn't match this country to a supported outline yet.":
    "Δεν ήταν δυνατή η αντιστοίχιση αυτής της χώρας με κάποιο υποστηριζόμενο περίγραμμα ακόμη.",

  // Supplier detail + views
  "Loading supplier workspace...": "Φόρτωση χώρου εργασίας προμηθευτή...",
  "No supplier found": "Δεν βρέθηκε προμηθευτής",
  "This supplier record could not be located.":
    "Δεν ήταν δυνατός ο εντοπισμός αυτής της εγγραφής προμηθευτή.",
  "Back to suppliers": "Επιστροφή στους προμηθευτές",
  "Purchase volume": "Όγκος παραγγελιών",
  "Total order value per date for this supplier":
    "Συνολική αξία παραγγελιών ανά ημερομηνία για αυτόν τον προμηθευτή",
  "Orders you send to this supplier will start building the chart automatically.":
    "Οι παραγγελίες που στέλνετε σε αυτόν τον προμηθευτή θα αρχίσουν να δημιουργούν το γράφημα αυτόματα.",
  "Create your organization first to start building supplier records and procurement history.":
    "Δημιουργήστε πρώτα τον οργανισμό σας για να ξεκινήσετε να χτίζετε εγγραφές προμηθευτών και ιστορικό αγορών.",
  "Last Order": "Τελευταία παραγγελία",
  "Linked Items": "Συνδεδεμένα είδη",
  "Open Orders": "Ανοιχτές παραγγελίες",
  "Open in orders": "Άνοιγμα στις παραγγελίες",
  lifetime: "συνολικά",
  Unrated: "Χωρίς αξιολόγηση",

  // Inventory Management
  "Inventory Management": "Διαχείριση Αποθέματος",
  "Manage your product inventory and stock levels":
    "Διαχειριστείτε το απόθεμα και τα επίπεδα αποθέματος των προϊόντων σας",
  "Complete inventory control and stock management":
    "Πλήρης έλεγχος αποθέματος και διαχείριση αποθήκης",
  "Product Catalog": "Κατάλογος Προϊόντων",
  "Manage your entire product catalog in one place":
    "Διαχειριστείτε ολόκληρο τον κατάλογο προϊόντων σας σε ένα μέρος",
  "Add and edit products": "Προσθήκη και επεξεργασία προϊόντων",
  "Product categories and tags": "Κατηγορίες και ετικέτες προϊόντων",
  "Barcode and SKU management": "Διαχείριση Barcode και SKU",
  "Product images and descriptions": "Εικόνες και περιγραφές προϊόντων",
  "Stock Tracking": "Παρακολούθηση Αποθέματος",
  "Real-time inventory tracking and alerts":
    "Παρακολούθηση αποθέματος σε πραγματικό χρόνο και ειδοποιήσεις",
  "Current stock levels": "Τρέχοντα επίπεδα αποθέματος",
  "Low stock alerts": "Ειδοποιήσεις χαμηλού αποθέματος",
  "Stock movement history": "Ιστορικό κίνησης αποθέματος",
  "Reorder point notifications": "Ειδοποιήσεις σημείου επαναπαραγγελίας",
  "Purchase Orders": "Παραγγελίες",
  "Quarter 1": "1ο Τρίμηνο",
  "Quarter 2": "2ο Τρίμηνο",
  "Quarter 3": "3ο Τρίμηνο",
  "Quarter 4": "4ο Τρίμηνο",
  "Covers recorded customer sales for the selected quarter. VAT is derived from gross (VAT-inclusive) line totals.":
    "Καλύπτει τις καταχωρημένες πωλήσεις πελατών για το επιλεγμένο τρίμηνο. Ο ΦΠΑ υπολογίζεται από τα μεικτά (με ΦΠΑ) σύνολα γραμμών.",
  "VAT rate": "Συντελεστής ΦΠΑ",
  "Update available": "Διαθέσιμη ενημέρωση",
  "A new version of LM Korvin is ready. Refresh to load it.":
    "Μια νέα έκδοση του LM Korvin είναι έτοιμη. Ανανεώστε για να τη φορτώσετε.",
  // ── New feature strings (2026-07): reminders, receivables, recurring
  //    expenses, receive-now, CSV/VAT, products/services advanced ──
  "Needs attention": "Χρειάζονται προσοχή",
  "All clear — nothing needs your attention.":
    "Όλα εντάξει — τίποτα δεν χρειάζεται την προσοχή σας.",
  "Out of stock": "Εξαντλήθηκε",
  min: "ελάχ.",
  Owes: "Οφείλει",
  "Unpaid bill": "Ανεξόφλητος λογαριασμός",
  "Upcoming appointment": "Επερχόμενο ραντεβού",
  Due: "Λήγει",
  Expenses: "Έξοδα",
  "Unpaid (on credit)": "Ανεξόφλητο (επί πιστώσει)",
  "Amount paid so far": "Ποσό που πληρώθηκε μέχρι τώρα",
  Outstanding: "Υπόλοιπο",
  "Receive now (add to stock immediately)":
    "Παραλαβή τώρα (άμεση προσθήκη στο απόθεμα)",
  "Received on creation": "Παραλήφθηκε κατά τη δημιουργία",
  "Purchase order created and received into stock":
    "Η παραγγελία δημιουργήθηκε και παραλήφθηκε στο απόθεμα",
  "Recurring expenses": "Επαναλαμβανόμενα έξοδα",
  "Rent, utilities, subscriptions — generate each period's bill in one click.":
    "Ενοίκιο, λογαριασμοί, συνδρομές — δημιουργήστε τον λογαριασμό κάθε περιόδου με ένα κλικ.",
  "Add recurring expense": "Προσθήκη επαναλαμβανόμενου εξόδου",
  "Update recurring expense": "Ενημέρωση επαναλαμβανόμενου εξόδου",
  "The recurring expense was saved.": "Το επαναλαμβανόμενο έξοδο αποθηκεύτηκε.",
  "The recurring expense was removed.": "Το επαναλαμβανόμενο έξοδο αφαιρέθηκε.",
  "Suppliers, purchase orders, and expenses":
    "Προμηθευτές, παραγγελίες αγοράς και έξοδα",
  "Manage your suppliers and purchase orders, and track the expenses, payments, and recurring bills that pay them — all from this page.":
    "Διαχειριστείτε τους προμηθευτές και τις παραγγελίες αγοράς σας, και παρακολουθήστε τα έξοδα, τις πληρωμές και τους επαναλαμβανόμενους λογαριασμούς που τα πληρώνουν — όλα από αυτήν τη σελίδα.",
  "Edit recurring expense": "Επεξεργασία επαναλαμβανόμενου εξόδου",
  "No recurring expenses yet.": "Δεν υπάρχουν ακόμη επαναλαμβανόμενα έξοδα.",
  Cadence: "Συχνότητα",
  Weekly: "Εβδομαδιαία",
  Monthly: "Μηνιαία",
  Quarterly: "Τριμηνιαία",
  Yearly: "Ετήσια",
  "Next due": "Επόμενη λήξη",
  "Next due date": "Ημερομηνία επόμενης λήξης",
  "Create bill": "Δημιουργία λογαριασμού",
  "An expense bill was created and the next due date advanced.":
    "Δημιουργήθηκε λογαριασμός εξόδου και η επόμενη ημερομηνία λήξης προχώρησε.",
  "Couldn't create bill": "Δεν ήταν δυνατή η δημιουργία λογαριασμού",
  "Name and next due date are required":
    "Το όνομα και η ημερομηνία επόμενης λήξης είναι υποχρεωτικά",
  "e.g. Office rent": "π.χ. Ενοίκιο γραφείου",
  "Advanced options": "Προχωρημένες επιλογές",
  "VAT summary": "Σύνοψη ΦΠΑ",
  "Export CSV": "Εξαγωγή CSV",
  "Net sales": "Καθαρές πωλήσεις",
  "VAT collected": "ΦΠΑ που εισπράχθηκε",
  Gross: "Μεικτό",
  "Streamline your ordering process":
    "Απλοποιήστε τη διαδικασία παραγγελίας σας",
  "Create and manage purchase orders": "Δημιουργία και διαχείριση παραγγελιών",
  "Supplier tracking": "Παρακολούθηση προμηθευτών",
  "Order status updates": "Ενημερώσεις κατάστασης παραγγελίας",
  "Receiving and inspection": "Παραλαβή και επιθεώρηση",
  "Inventory Reports": "Αναφορές Αποθέματος",
  "Detailed insights into your inventory":
    "Λεπτομερείς πληροφορίες για το απόθεμά σας",
  "Stock valuation reports": "Αναφορές αποτίμησης αποθέματος",
  "Turnover analysis": "Ανάλυση κύκλου εργασιών",
  "Dead stock identification": "Εντοπισμός νεκρού αποθέματος",
  "Export to Excel/PDF": "Εξαγωγή σε Excel/PDF",

  // Loyalty Programs
  "Loyalty Programs": "Προγράμματα Πίστης",
  "Reward your loyal customers": "Ανταμείψτε τους πιστούς πελάτες σας",
  "Points-based rewards system": "Σύστημα ανταμοιβών με πόντους",
  "Membership tiers": "Επίπεδα συνδρομής",
  "Special discounts and offers": "Ειδικές εκπτώσεις και προσφορές",
  "Birthday and anniversary rewards": "Ανταμοιβές γενεθλίων και επετείων",
  "Communication Tools": "Εργαλεία Επικοινωνίας",
  "Stay connected with your customers":
    "Μείνετε συνδεδεμένοι με τους πελάτες σας",
  "Email campaigns": "Καμπάνιες email",
  "SMS notifications": "Ειδοποιήσεις SMS",
  "Automated reminders": "Αυτόματες υπενθυμίσεις",
  "Newsletter subscriptions": "Συνδρομές newsletter",
  "Customer Analytics": "Αναλύσεις Πελατών",
  "Understand your customer behavior":
    "Κατανοήστε τη συμπεριφορά των πελατών σας",
  "Customer lifetime value": "Αξία ζωής πελάτη",
  "Purchase patterns analysis": "Ανάλυση προτύπων αγοράς",
  "Retention rate tracking": "Παρακολούθηση ποσοστού διατήρησης",
  "Churn prediction": "Πρόβλεψη απώλειας πελατών",

  // Advanced Reports
  "Advanced Reports": "Προηγμένες Αναφορές",
  "Sales Reports": "Αναφορές Πωλήσεων",
  "Sales Service": "Υπηρεσία Πωλήσεων",
  Sales: "Πωλήσεις",
  "Revenue and customer transactions": "Έσοδα και συναλλαγές πελατών",
  "Monitor revenue, transaction volume, and customer purchase history in one place.":
    "Παρακολουθήστε έσοδα, όγκο συναλλαγών και ιστορικό αγορών πελατών σε ένα σημείο.",
  "Create your organization first to unlock sales activity tracking and customer transaction history.":
    "Δημιουργήστε πρώτα τον οργανισμό σας για να ενεργοποιήσετε την παρακολούθηση πωλήσεων και το ιστορικό συναλλαγών πελατών.",
  "Track and analyze customer sales transactions":
    "Παρακολούθηση και ανάλυση συναλλαγών πωλήσεων πελατών",
  "Sales Transactions": "Συναλλαγές Πωλήσεων",
  "Customer Purchase Summary": "Σύνοψη Αγορών Πελατών",
  "Filter Transactions": "Φιλτράρισμα Συναλλαγών",
  "Filter Customers": "Φιλτράρισμα Πελατών",
  "Search customers...": "Αναζήτηση πελατών...",
  "No customers match your filters":
    "Δεν υπάρχουν πελάτες που να ταιριάζουν με τα φίλτρα σας",
  "Customers with Sales": "Πελάτες με Πωλήσεις",
  "Active customers with purchases": "Ενεργοί πελάτες με αγορές",
  "From customer sales": "Από πωλήσεις πελατών",
  "Total Transactions": "Σύνολο Συναλλαγών",
  "Customer purchases": "Αγορές πελατών",
  "Record Sale": "Καταχώρηση Πώλησης",
  "Search sales...": "Αναζήτηση πωλήσεων...",
  "All customers": "Όλοι οι πελάτες",
  Company: "Εταιρεία",
  Payment: "Πληρωμή",
  Notes: "Σημειώσεις",
  "N/A": "Δ/Υ",
  "Customer Name": "Όνομα Πελάτη",
  Purchases: "Αγορές",
  "Total Spent": "Συνολικά Ξοδευμένα",
  "Avg. Purchase": "Μέση Αγορά",
  "No sales match your filters":
    "Δεν υπάρχουν πωλήσεις που να ταιριάζουν με τα φίλτρα σας",
  "No customer sales recorded yet":
    "Δεν έχουν καταγραφεί ακόμα πωλήσεις πελατών",
  "No customer data available": "Δεν υπάρχουν διαθέσιμα δεδομένα πελατών",
  "Are you sure you want to delete this sale for":
    "Είστε σίγουροι ότι θέλετε να διαγράψετε αυτή την πώληση για",
  "The customer sale has been removed successfully.":
    "Η πώληση πελάτη αφαιρέθηκε με επιτυχία.",
  "Customer sale has been saved successfully.":
    "Η πώληση πελάτη αποθηκεύτηκε με επιτυχία.",
  "Edit Customer Sale": "Επεξεργασία Πώλησης Πελάτη",
  "Record Customer Sale": "Καταχώρηση Πώλησης Πελάτη",
  "Update the customer sale information":
    "Ενημέρωση των πληροφοριών πώλησης πελάτη",
  "Record a new sale for a customer": "Καταχώρηση νέας πώλησης για πελάτη",
  "Select customer": "Επιλέξτε πελάτη",
  "Pick a date": "Επιλέξτε ημερομηνία",
  "Purchase cost": "Κόστος αγοράς",
  "No purchase cost recorded": "Δεν έχει καταγραφεί κόστος αγοράς",
  View: "Προβολή",
  "Converted to sale": "Μετατράπηκε σε πώληση",
  "No items on this quote.": "Δεν υπάρχουν είδη σε αυτήν την προσφορά.",
  "View quote": "Προβολή προσφοράς",
  "Quote actions": "Ενέργειες προσφοράς",
  "Order actions": "Ενέργειες παραγγελίας",
  "Manage payment": "Διαχείριση πληρωμής",
  "From orders": "Από παραγγελίες",
  "Payment history": "Ιστορικό πληρωμών",
  "Status history": "Ιστορικό κατάστασης",
  Created: "Δημιουργήθηκε",
  "Full price": "Πλήρης τιμή",
  "Nothing has been paid yet.": "Δεν έχει πληρωθεί τίποτα ακόμη.",
  "Record the amount paid so far.":
    "Καταγράψτε το ποσό που έχει πληρωθεί μέχρι στιγμής.",
  "The expense is fully paid.": "Το έξοδο είναι πλήρως πληρωμένο.",
  "Record the amount paid so far on this expense.":
    "Καταγράψτε το ποσό που έχει πληρωθεί μέχρι στιγμής για αυτό το έξοδο.",
  "Record the expense as fully paid.":
    "Καταγράψτε το έξοδο ως πλήρως πληρωμένο.",
  "Payment status is set with “Manage payment” on the expense row.":
    "Η κατάσταση πληρωμής ορίζεται με τη «Διαχείριση πληρωμής» στη γραμμή του εξόδου.",
  "Payment is managed on the Expenses tab.":
    "Η πληρωμή διαχειρίζεται στην καρτέλα Έξοδα.",
  "Payment for this order is handled on the Expenses tab.":
    "Η πληρωμή αυτής της παραγγελίας διαχειρίζεται στην καρτέλα Έξοδα.",
  "Payment is managed under “Manage payment”.":
    "Η πληρωμή διαχειρίζεται από τη «Διαχείριση πληρωμής».",
  "Payment status is managed on the Expenses tab.":
    "Η κατάσταση πληρωμής διαχειρίζεται στην καρτέλα Έξοδα.",
  "No supplier": "Χωρίς προμηθευτή",
  Apply: "Εφαρμογή",
  Sort: "Ταξινόμηση",
  "Record the amount paid so far on this order.":
    "Καταγράψτε το ποσό που έχει πληρωθεί μέχρι στιγμής για αυτήν την παραγγελία.",
  "Receive items": "Παραλαβή ειδών",
  "Approve this order so it can advance and receive stock.":
    "Εγκρίνετε αυτήν την παραγγελία ώστε να προχωρήσει και να παραλάβει απόθεμα.",
  "This order is already approved.": "Αυτή η παραγγελία έχει ήδη εγκριθεί.",
  "This order doesn't require approval.":
    "Αυτή η παραγγελία δεν απαιτεί έγκριση.",
  "Record received quantities and add the stock.":
    "Καταγράψτε τις παραληφθείσες ποσότητες και προσθέστε το απόθεμα.",
  "Available once the order is approved or placed.":
    "Διαθέσιμο μόλις η παραγγελία εγκριθεί ή καταχωρηθεί.",
  "Mark as pending": "Σήμανση ως εκκρεμής",
  "Move the order into the pending queue.":
    "Μετακινήστε την παραγγελία στην ουρά εκκρεμών.",
  "Mark as approved": "Σήμανση ως εγκεκριμένη",
  "Approve the order so it can be placed and received.":
    "Εγκρίνετε την παραγγελία ώστε να καταχωρηθεί και να παραληφθεί.",
  "Mark as ordered": "Σήμανση ως καταχωρημένη",
  "Record that the order was placed with the supplier.":
    "Καταγράψτε ότι η παραγγελία καταχωρήθηκε στον προμηθευτή.",
  "Close order": "Κλείσιμο παραγγελίας",
  "Close a fully received order.":
    "Κλείστε μια πλήρως παραληφθείσα παραγγελία.",
  "Return to draft": "Επιστροφή σε πρόχειρο",
  "Send the order back to draft for edits.":
    "Επιστρέψτε την παραγγελία σε πρόχειρο για επεξεργασία.",
  "Not available for a {{status}} order.":
    "Μη διαθέσιμο για παραγγελία σε κατάσταση {{status}}.",
  "Mark as unpaid": "Σήμανση ως απλήρωτη",
  "Record that nothing has been paid yet.":
    "Καταγράψτε ότι δεν έχει πληρωθεί τίποτα ακόμη.",
  "Mark as partially paid": "Σήμανση ως μερικώς πληρωμένη",
  "Record that part of the order has been paid.":
    "Καταγράψτε ότι μέρος της παραγγελίας έχει πληρωθεί.",
  "Mark as paid": "Σήμανση ως πληρωμένη",
  "Record the order as fully paid.":
    "Καταγράψτε την παραγγελία ως πλήρως πληρωμένη.",
  "This is the current payment status.":
    "Αυτή είναι η τρέχουσα κατάσταση πληρωμής.",
  "Unknown supplier": "Άγνωστος προμηθευτής",
  "Order date": "Ημερομηνία παραγγελίας",
  "Expected date": "Αναμενόμενη ημερομηνία",
  "No items on this order.": "Δεν υπάρχουν είδη σε αυτήν την παραγγελία.",
  "View order": "Προβολή παραγγελίας",
  Lifecycle: "Κύκλος ζωής",
  Sharing: "Κοινοποίηση",
  "Copy public page link": "Αντιγραφή συνδέσμου δημόσιας σελίδας",
  "Record that you sent this quote to the customer.":
    "Καταγράψτε ότι στείλατε αυτήν την προσφορά στον πελάτη.",
  "Accept the quote and create a sale from its lines.":
    "Αποδεχτείτε την προσφορά και δημιουργήστε πώληση από τις γραμμές της.",
  "Record that the customer declined this quote.":
    "Καταγράψτε ότι ο πελάτης απέρριψε αυτήν την προσφορά.",
  "Copy a link the customer can open to accept or decline online.":
    "Αντιγράψτε σύνδεσμο που ο πελάτης μπορεί να ανοίξει για αποδοχή ή απόρριψη διαδικτυακά.",
  "This quote has already been sent.": "Αυτή η προσφορά έχει ήδη σταλεί.",
  "This quote was converted to a sale.":
    "Αυτή η προσφορά μετατράπηκε σε πώληση.",
  "This quote was declined.": "Αυτή η προσφορά απορρίφθηκε.",
  "Already converted to a sale.": "Έχει ήδη μετατραπεί σε πώληση.",
  "This quote was accepted.": "Αυτή η προσφορά έγινε αποδεκτή.",
  "This quote is already declined.": "Αυτή η προσφορά είναι ήδη απορριφθείσα.",
  "The quote is marked as sent and ready to share.":
    "Η προσφορά σημάνθηκε ως απεσταλμένη και είναι έτοιμη για κοινοποίηση.",
  "The quote is recorded as declined.":
    "Η προσφορά καταγράφηκε ως απορριφθείσα.",
  "The quote and its lines were removed.":
    "Η προσφορά και οι γραμμές της αφαιρέθηκαν.",
  "Your changes were saved.": "Οι αλλαγές σας αποθηκεύτηκαν.",
  "The quote is ready to send.": "Η προσφορά είναι έτοιμη για αποστολή.",
  "B.R.O. Agent": "Πράκτορας B.R.O.",
  "Pick date & time": "Επιλέξτε ημερομηνία & ώρα",
  Hour: "Ώρα",
  Minute: "Λεπτό",
  "Payment Method": "Μέθοδος Πληρωμής",
  Card: "Κάρτα",
  "Bank Transfer": "Τραπεζική Μεταφορά",
  "Optional notes": "Προαιρετικές σημειώσεις",
  "Average Transaction": "Μέση Συναλλαγή",
  "Per transaction": "Ανά συναλλαγή",
  "All Payment Methods": "Όλες οι Μέθοδοι Πληρωμής",
  sales: "πωλήσεις",
  "All Sales": "Όλες οι Πωλήσεις",
  // Products & Services Catalog
  "Products & Services": "Προϊόντα & Υπηρεσίες",
  "Browse the official AADE templates and curate your own catalog for quick POS entry.":
    "Περιηγηθείτε στα επίσημα πρότυπα της ΑΑΔΕ και δημιουργήστε τον δικό σας κατάλογο για γρήγορη καταχώριση POS.",
  "Template library": "Βιβλιοθήκη προτύπων",
  "Collapse template library": "Σύμπτυξη βιβλιοθήκης προτύπων",
  "Expand template library": "Ανάπτυξη βιβλιοθήκης προτύπων",
  "Provide the required tax category details to add this item manually.":
    "Παρέχετε τα απαραίτητα στοιχεία ΚΑΔ για να προσθέσετε αυτό το στοιχείο χειροκίνητα.",
  "Manual template details": "Στοιχεία χειροκίνητου προτύπου",
  "Provide the AADE category information for this manual entry.":
    "Συμπληρώστε τα στοιχεία ΚΑΔ της ΑΑΔΕ για αυτήν τη χειροκίνητη καταχώρηση.",
  "Category code (ΚΑΔ)": "Κωδικός κατηγορίας (ΚΑΔ)",
  "e.g. 5610": "π.χ. 5610",
  "Category label": "Περιγραφή κατηγορίας",
  "Short description of the activity": "Σύντομη περιγραφή της δραστηριότητας",
  "Template name (official)": "Όνομα προτύπου (επίσημο)",
  "Official template name": "Επίσημο όνομα προτύπου",
  "Item type": "Τύπος στοιχείου",
  "Select item type": "Επιλέξτε τύπο στοιχείου",
  Product: "Προϊόν",
  Service: "Υπηρεσία",
  Bundle: "Πακέτο",
  Pieces: "Τεμάχια",
  Kilograms: "Κιλά",
  Grams: "Γραμμάρια",
  Liters: "Λίτρα",
  Milliliters: "Χιλιοστόλιτρα",
  Meters: "Μέτρα",
  Centimeters: "Εκατοστά",
  Box: "Κουτί",
  Pack: "Πακέτο",
  Set: "Σετ",
  Hours: "Ώρες",
  Days: "Ημέρες",
  Sessions: "Συνεδρίες",
  Guests: "Επισκέπτες",
  product: "Προϊόν",
  service: "Υπηρεσία",
  bundle: "Πακέτο",
  "Template description (optional)": "Περιγραφή προτύπου (προαιρετική)",
  "This appears in bookkeeping exports only.":
    "Αφορά μόνο τις εξαγωγές λογιστικής.",
  "Please provide category code, category label, and template name.":
    "Παρακαλούμε συμπληρώστε ΚΑΔ, περιγραφή κατηγορίας και όνομα προτύπου.",
  "Search Greek government templates and add them to your catalog.":
    "Αναζητήστε τα πρότυπα της ΑΑΔΕ και προσθέστε τα στον κατάλογό σας.",
  "Add manual item": "Προσθήκη χειροκίνητου στοιχείου",
  "Search by name, category or code": "Αναζήτηση με όνομα, κατηγορία ή κωδικό",
  "Filter by type": "Φιλτράρισμα κατά τύπο",
  "Filter by sector": "Φιλτράρισμα ανά κλάδο",
  "All types": "Όλοι οι τύποι",
  "All sectors": "Όλοι οι κλάδοι",
  Products: "Προϊόντα",
  Bundles: "Πακέτα",
  Category: "Κατηγορία",
  Template: "Πρότυπο",
  Unit: "Μονάδα",
  VAT: "ΦΠΑ",
  αφορολόγητο: "αφορολόγητο",
  Action: "Ενέργεια",
  "Catalog active badge": "ΕΝΕΡΓΟ",
  "Catalog inactive badge": "ΑΝΕΝΕΡΓΟ",
  Add: "Προσθήκη",
  Price: "Τιμή",
  "Unable to load templates": "Αδυναμία φόρτωσης προτύπων",
  "Please try again in a few moments.": "Δοκιμάστε ξανά σε λίγο.",
  "Unable to load catalog": "Αδυναμία φόρτωσης καταλόγου",
  "Refresh the page or try again shortly.":
    "Ανανεώστε τη σελίδα ή δοκιμάστε ξανά σε λίγο.",
  "Select a template first.": "Επιλέξτε πρώτα ένα πρότυπο.",
  "Catalog item added": "Το προϊόν καταλόγου προστέθηκε",
  "The template is now available in your catalog.":
    "Το πρότυπο είναι πλέον διαθέσιμο στον κατάλογό σας.",
  "Catalog item deleted": "Το στοιχείο καταλόγου διαγράφηκε",
  "Unable to save catalog item": "Αδυναμία αποθήκευσης προϊόντος καταλόγου",
  "Check your input and try again.":
    "Ελέγξτε τα στοιχεία σας και δοκιμάστε ξανά.",
  "Select a catalog entry first.": "Επιλέξτε πρώτα μια εγγραφή καταλόγου.",
  "Catalog item updated": "Το προϊόν καταλόγου ενημερώθηκε",
  "Changes saved successfully.": "Οι αλλαγές αποθηκεύτηκαν με επιτυχία.",
  "Unable to update item": "Αδυναμία ενημέρωσης στοιχείου",
  "Please try again.": "Παρακαλώ δοκιμάστε ξανά.",
  "Something went wrong. Please try again.":
    "Κάτι πήγε στραβά. Δοκιμάστε ξανά.",
  "Report name is required": "Απαιτείται όνομα αναφοράς.",
  "Plans & pricing": "Πλάνα & τιμές",
  "Pick the plan that fits your team. Every plan includes B.R.O. AI credits — upgrade any time.":
    "Επιλέξτε το πλάνο που ταιριάζει στην ομάδα σας. Κάθε πλάνο περιλαμβάνει credits AI του B.R.O. — αναβαθμίστε όποτε θέλετε.",
  "Most popular": "Δημοφιλέστερο",
  "credits/mo": "credits/μήνα",
  seats: "θέσεις",
  Included: "Περιλαμβάνεται",
  "Contact sales": "Επικοινωνία με πωλήσεις",
  Annual: "Ετήσια",
  "/yr": "/έτος",
  "Annual billing includes two months free.":
    "Η ετήσια χρέωση περιλαμβάνει δύο μήνες δωρεάν.",
  "Billing period": "Περίοδος χρέωσης",
  Upgrade: "Αναβάθμιση",
  Downgrade: "Υποβάθμιση",
  "Redirecting…": "Ανακατεύθυνση…",
  "Saving…": "Αποθήκευση…",
  "Only owners and admins can change the plan":
    "Μόνο ιδιοκτήτες και διαχειριστές μπορούν να αλλάξουν το πλάνο",
  "Ask an owner or admin to change the plan.":
    "Ζητήστε από έναν ιδιοκτήτη ή διαχειριστή να αλλάξει το πλάνο.",
  "Couldn't start checkout": "Δεν ήταν δυνατή η έναρξη πληρωμής",
  "Couldn't change plan": "Δεν ήταν δυνατή η αλλαγή πλάνου",
  "Core operations modules": "Βασικές ενότητες λειτουργιών",
  "CSV export": "Εξαγωγή CSV",
  "All core modules": "Όλες οι βασικές ενότητες",
  "Standard reports": "Τυπικές αναφορές",
  "Report builder": "Δημιουργός αναφορών",
  "myDATA / AADE submission": "Υποβολή myDATA / ΑΑΔΕ",
  "Accounting export": "Λογιστική εξαγωγή",
  "Priority support": "Υποστήριξη προτεραιότητας",
  "Multi-organization": "Πολλαπλοί οργανισμοί",
  "Bulk B.R.O. ingest": "Μαζική εισαγωγή B.R.O.",
  "Basic SSO": "Βασικό SSO",
  "SLA + dedicated support": "SLA + αποκλειστική υποστήριξη",
  "Custom limits & invoicing": "Προσαρμοσμένα όρια & τιμολόγηση",
  "B.R.O. usage is measured in agent credits.":
    "Η χρήση του B.R.O. μετριέται σε agent credits.",
  "Prices include VAT.": "Οι τιμές περιλαμβάνουν ΦΠΑ.",
  "VAT included": "Συμπεριλαμβάνεται ΦΠΑ",
  "Billing & usage": "Συνδρομές & χρήση",
  "Subscriptions & usage": "Συνδρομές & χρήση",
  "Your plan, B.R.O. AI credits, and payment management.":
    "Το πλάνο σας, τα credits AI του B.R.O. και η διαχείριση πληρωμών.",
  "/mo": "/μήνα",
  "Current plan": "Τρέχον πλάνο",
  Trial: "Δοκιμή",
  "Past due": "Εκκρεμής πληρωμή",
  Canceled: "Ακυρωμένο",
  Paused: "Σε παύση",
  "Your subscription is active.": "Η συνδρομή σας είναι ενεργή.",
  "Your trial is active until the listed reset date.":
    "Η δοκιμή σας είναι ενεργή μέχρι την αναγραφόμενη ημερομηνία ανανέωσης.",
  "Update your payment method to avoid interrupted billing features.":
    "Ενημερώστε τον τρόπο πληρωμής για να αποφύγετε διακοπές στις λειτουργίες χρέωσης.",
  "Your subscription has been canceled. Choose a plan to reactivate.":
    "Η συνδρομή σας έχει ακυρωθεί. Επιλέξτε πλάνο για επανενεργοποίηση.",
  "Billing is paused. Manage billing or choose a plan to resume.":
    "Η χρέωση είναι σε παύση. Διαχειριστείτε τη χρέωση ή επιλέξτε πλάνο για συνέχιση.",
  "Review your billing status.": "Ελέγξτε την κατάσταση χρέωσης.",
  "Choose a plan": "Επιλογή πλάνου",
  "Upgrade, downgrade, or switch plans any time.":
    "Αναβαθμίστε, υποβαθμίστε ή αλλάξτε πλάνο όποτε θέλετε.",
  "Downgrade to Free": "Υποβάθμιση σε Free",
  "Choose when the paid plan should end. You can keep paid access until the current billing period ends, or cancel immediately.":
    "Επιλέξτε πότε θα λήξει το πληρωμένο πλάνο. Μπορείτε να κρατήσετε την πληρωμένη πρόσβαση μέχρι το τέλος της τρέχουσας περιόδου ή να ακυρώσετε άμεσα.",
  "Keep current plan": "Διατήρηση τρέχοντος πλάνου",
  "Cancel at period end": "Ακύρωση στο τέλος περιόδου",
  "Keep paid access until the current billing period ends.":
    "Κρατήστε την πληρωμένη πρόσβαση μέχρι το τέλος της τρέχουσας περιόδου χρέωσης.",
  "Cancel immediately": "Άμεση ακύρωση",
  "End the paid plan now. The workspace drops to Free right away.":
    "Τερματίστε το πληρωμένο πλάνο τώρα. Ο χώρος εργασίας μεταπίπτει άμεσα στο Free.",
  "Cancellation scheduled": "Η ακύρωση προγραμματίστηκε",
  "Subscription canceled": "Η συνδρομή ακυρώθηκε",
  "Your paid plan stays active until the current billing period ends.":
    "Το πληρωμένο πλάνο παραμένει ενεργό μέχρι το τέλος της τρέχουσας περιόδου.",
  "Your organization is now on the Free plan.":
    "Ο οργανισμός σας είναι πλέον στο Free πλάνο.",
  "Change plan": "Αλλαγή πλάνου",
  "Upgrade plan": "Αναβάθμιση πλάνου",
  "You're using all": "Χρησιμοποιείτε και τις",
  "seats on your plan. Upgrade to invite more members.":
    "θέσεις του πλάνου σας. Αναβαθμίστε για να προσκαλέσετε περισσότερα μέλη.",
  "You've reached your plan's seat limit.":
    "Φτάσατε το όριο θέσεων του πλάνου σας.",
  // Locations module
  "Warehouse & site management": "Διαχείριση αποθηκών & εγκαταστάσεων",
  "Create your organization first to unlock location management.":
    "Δημιουργήστε πρώτα τον οργανισμό σας για να ξεκλειδώσετε τη διαχείριση τοποθεσιών.",
  "Search by name, code, city or phone...":
    "Αναζήτηση με όνομα, κωδικό, πόλη ή τηλέφωνο...",
  "Create your first location with the New location button.":
    "Δημιουργήστε την πρώτη σας τοποθεσία με το κουμπί Νέα τοποθεσία.",
  Locations: "Τοποθεσίες",
  locations: "τοποθεσίες",
  "Warehouses, stores and business sites":
    "Αποθήκες, καταστήματα και εγκαταστάσεις",
  "Warehouses, stores and business sites. Every product, service, person and order belongs to one.":
    "Αποθήκες, καταστήματα και εγκαταστάσεις. Κάθε προϊόν, υπηρεσία, εργαζόμενος και παραγγελία ανήκει σε μία.",
  "Warehouses, stores, offices and other business sites.":
    "Αποθήκες, καταστήματα, γραφεία και άλλες εγκαταστάσεις της επιχείρησης.",
  "New location": "Νέα τοποθεσία",
  "Edit location": "Επεξεργασία τοποθεσίας",
  "Delete location": "Διαγραφή τοποθεσίας",
  "Delete location?": "Διαγραφή τοποθεσίας;",
  "Create location": "Δημιουργία τοποθεσίας",
  "Location created": "Η τοποθεσία δημιουργήθηκε",
  "Location updated": "Η τοποθεσία ενημερώθηκε",
  "Location deleted": "Η τοποθεσία διαγράφηκε",
  "Couldn't save the location": "Αδυναμία αποθήκευσης τοποθεσίας",
  "Couldn't delete the location": "Αδυναμία διαγραφής τοποθεσίας",
  "Couldn't load locations — retry":
    "Αδυναμία φόρτωσης τοποθεσιών — δοκιμάστε ξανά",
  "No locations yet": "Δεν υπάρχουν τοποθεσίες",
  "No locations yet — create one": "Δεν υπάρχουν τοποθεσίες — δημιουργήστε μία",
  "Select location": "Επιλέξτε τοποθεσία",
  "Select type": "Επιλέξτε τύπο",
  "e.g. Central Warehouse": "π.χ. Κεντρική Αποθήκη",
  "Auto (e.g. WHS-01)": "Αυτόματος (π.χ. WHS-01)",
  "Add any internal notes about this location":
    "Προσθέστε εσωτερικές σημειώσεις για αυτήν την τοποθεσία",
  "Create your first location — new products, personnel and orders require one.":
    "Δημιουργήστε την πρώτη σας τοποθεσία — νέα προϊόντα, προσωπικό και παραγγελίες απαιτούν μία.",
  "Records assigned to this location must be reassigned before it can be deleted.":
    "Οι εγγραφές αυτής της τοποθεσίας πρέπει πρώτα να μεταφερθούν σε άλλη για να διαγραφεί.",
  "Default location (used when records don't specify one)":
    "Προεπιλεγμένη τοποθεσία (όταν οι εγγραφές δεν ορίζουν άλλη)",
  "Default location": "Προεπιλεγμένη τοποθεσία",
  Default: "Προεπιλογή",
  Warehouse: "Αποθήκη",
  Warehouses: "Αποθήκες",
  Store: "Κατάστημα",
  Stores: "Καταστήματα",
  Office: "Γραφείο",
  Garage: "Συνεργείο",
  Site: "Εγκατάσταση",
  "Postal code": "Ταχυδρομικός κώδικας",
  "Save changes": "Αποθήκευση αλλαγών",
  "Manage billing": "Διαχείριση χρέωσης",
  "Manage subscription": "Διαχείριση συνδρομής",
  "Choose a paid plan": "Επιλέξτε πληρωμένο πλάνο",
  "Opening…": "Άνοιγμα…",
  "B.R.O. AI credits": "Credits AI του B.R.O.",
  credits: "credits",
  Unlimited: "Απεριόριστα",
  "Credits exhausted — B.R.O. is paused until you top up or upgrade.":
    "Τα credits εξαντλήθηκαν — ο B.R.O. είναι σε παύση μέχρι να ανανεώσετε ή να αναβαθμίσετε.",
  "Couldn't start top-up": "Δεν ήταν δυνατή η έναρξη ανανέωσης credits",
  "Buy top-up": "Αγορά top-up",
  Resets: "Ανανεώνεται",
  Seats: "Θέσεις",
  included: "περιλαμβάνονται",
  used: "σε χρήση",
  left: "διαθέσιμες",
  "Manage team": "Διαχείριση ομάδας",
  "Couldn't open the billing portal":
    "Δεν ήταν δυνατό το άνοιγμα της πύλης χρέωσης",
  "Premium features": "Premium λειτουργίες",
  "Available in your plan": "Διαθέσιμο στο πλάνο σας",
  "Upgrade to unlock": "Αναβαθμίστε για ξεκλείδωμα",
  "Choose a paid plan before opening subscription management.":
    "Επιλέξτε πληρωμένο πλάνο πριν ανοίξετε τη διαχείριση συνδρομής.",
  "Subscription management is not available for this organization yet.":
    "Η διαχείριση συνδρομής δεν είναι ακόμη διαθέσιμη για αυτόν τον οργανισμό.",
  "Credits used": "Credits που χρησιμοποιήθηκαν",
  "top-up credits remaining": "credits top-up που απομένουν",
  "Credits remaining": "Credits που απομένουν",
  "B.R.O. credits exhausted": "Τα credits του B.R.O. εξαντλήθηκαν",
  "Top up or upgrade your plan to continue using B.R.O.":
    "Ανανεώστε credits ή αναβαθμίστε το πλάνο για να συνεχίσετε να χρησιμοποιείτε τον B.R.O.",
  "Open billing": "Άνοιγμα χρέωσης",
  "Item reactivated": "Το στοιχείο ενεργοποιήθηκε ξανά",
  "The entry is available for new sales.":
    "Η εγγραφή είναι διαθέσιμη για νέες πωλήσεις.",
  "Item deactivated": "Το στοιχείο απενεργοποιήθηκε",
  "Existing sales keep their link, but new ones cannot use it.":
    "Οι υπάρχουσες πωλήσεις διατηρούν τη σύνδεση, αλλά οι νέες δεν μπορούν να τη χρησιμοποιήσουν.",
  "Unable to change status": "Αδυναμία αλλαγής κατάστασης",
  "Unable to delete catalog item":
    "Δεν είναι δυνατή η διαγραφή του στοιχείου καταλόγου",
  "You cannot delete this item because recorded sales still reference it.":
    "Δεν μπορείτε να διαγράψετε αυτό το στοιχείο γιατί υπάρχουν καταχωρημένες πωλήσεις που το χρησιμοποιούν.",
  "No templates match your search yet.":
    "Δεν υπάρχουν πρότυπα που να ταιριάζουν με την αναζήτησή σας.",
  "Showing up to {{count}} templates": "Εμφανίζονται έως {{count}} πρότυπα",
  "Store catalog": "Κατάλογος καταστήματος",
  "Manage the products and services your team can select during sales.":
    "Διαχειριστείτε τα προϊόντα και τις υπηρεσίες που μπορεί να επιλέξει η ομάδα σας στις πωλήσεις.",
  "Potential Sales": "Πιθανές Πωλήσεις",
  "Potential Sale Items": "Είδη Πιθανών Πωλήσεων",
  "Available Potential Sales": "Διαθέσιμες Πιθανές Πωλήσεις",
  "Active Catalog Items": "Ενεργά Είδη Καταλόγου",
  "Enable the catalog items that should be suggested during appointment workflows.":
    "Ενεργοποιήστε τα είδη καταλόγου που πρέπει να προτείνονται στις ροές ραντεβού.",
  "Search potential sales": "Αναζήτηση πιθανών πωλήσεων",
  "Showing {{current}} of {{total}} potential sale items":
    "Εμφάνιση {{current}} από {{total}} είδη πιθανών πωλήσεων",
  "No potential sale items yet": "Δεν υπάρχουν είδη πιθανών πωλήσεων ακόμα",
  "Add catalog items in Products & Services, then choose which ones should be suggested for appointments.":
    "Προσθέστε είδη στον κατάλογο Προϊόντα & Υπηρεσίες και μετά επιλέξτε ποια θα προτείνονται στα ραντεβού.",
  "No potential sale items match your search":
    "Δεν υπάρχουν είδη πιθανών πωλήσεων που να ταιριάζουν με την αναζήτησή σας",
  "Potential sale enabled": "Η πιθανή πώληση ενεργοποιήθηκε",
  "This item can be suggested during appointments.":
    "Αυτό το είδος μπορεί να προτείνεται στα ραντεβού.",
  "Potential sale disabled": "Η πιθανή πώληση απενεργοποιήθηκε",
  "This item will not be suggested during appointments.":
    "Αυτό το είδος δεν θα προτείνεται στα ραντεβού.",
  "Unable to update potential sale":
    "Δεν ήταν δυνατή η ενημέρωση πιθανής πώλησης",
  "Show as potential sale": "Εμφάνιση ως πιθανή πώληση",
  "Hide as potential sale": "Απόκρυψη από πιθανές πωλήσεις",
  "Suggested in appointments": "Προτείνεται στα ραντεβού",
  "Not suggested": "Δεν προτείνεται",
  "Your catalog is empty. Add a template to get started.":
    "Ο κατάλογός σας είναι άδειος. Προσθέστε ένα πρότυπο για να ξεκινήσετε.",
  "No catalog entries match your filters.":
    "Δεν υπάρχουν εγγραφές καταλόγου που να ταιριάζουν με τα φίλτρα σας.",
  "Search catalog (name, code, category)...":
    "Αναζήτηση καταλόγου (όνομα, κωδικός, κατηγορία)...",
  "All statuses": "Όλες οι καταστάσεις",
  "Only active": "Μόνο ενεργά",
  "Only inactive": "Μόνο ανενεργά",
  Next: "Επόμενο",
  Previous: "Προηγούμενο",
  "Rows per page": "Γραμμές ανά σελίδα",
  Hide: "Απόκρυψη",
  Page: "Σελίδα",
  selected: "επιλεγμένες",
  "First page": "Πρώτη σελίδα",
  "Previous page": "Προηγούμενη σελίδα",
  "Next page": "Επόμενη σελίδα",
  "Last page": "Τελευταία σελίδα",
  "Showing {{start}}-{{end}} of {{total}} entries":
    "Εμφάνιση {{start}}-{{end}} από {{total}} εγγραφές",
  "Showing {{current}} of {{total}} catalog entries":
    "Εμφάνιση {{current}} από {{total}} προϊόντα ή υπηρεσίες",
  "The entry has been removed from your catalog.":
    "Η καταχώρηση αφαιρέθηκε από τον κατάλογό σας.",
  "Delete catalog item": "Διαγραφή στοιχείου καταλόγου",
  "This permanently removes the entry from your store catalog. This action cannot be undone.":
    "Αυτή η ενέργεια αφαιρεί οριστικά την εγγραφή από τον κατάλογο καταστήματος. Δεν μπορεί να αναιρεθεί.",
  "Delete item": "Διαγραφή στοιχείου",

  // Catalog Item Dialog
  "Add to catalog": "Προσθήκη στον κατάλογο",
  "Edit catalog item": "Επεξεργασία προϊόντος καταλόγου",
  "Customize the template before adding it to your catalog.":
    "Προσαρμόστε το πρότυπο πριν το προσθέσετε στον κατάλογό σας.",
  "Update the catalog entry details below.":
    "Ενημερώστε τα στοιχεία της εγγραφής καταλόγου παρακάτω.",
  "A name is required.": "Απαιτείται όνομα.",
  "Please provide a valid default price.":
    "Καταχωρίστε μια έγκυρη προεπιλεγμένη τιμή.",
  "Please provide a valid VAT rate.": "Καταχωρίστε έναν έγκυρο συντελεστή ΦΠΑ.",
  "Failed to save catalog item.": "Αποτυχία αποθήκευσης προϊόντος καταλόγου.",
  "Display name": "Εμφανιζόμενο όνομα",
  "How this item appears in your catalog":
    "Πώς εμφανίζεται το στοιχείο στον κατάλογό σας",
  "Managed from Inventory": "Διαχειρίζεται από το απόθεμα",
  "Managed from inventory": "Διαχειρίζεται από το απόθεμα",
  "This catalog item is managed from Inventory.":
    "Αυτό το στοιχείο καταλόγου διαχειρίζεται από το Απόθεμα.",
  "Edit name, price, unit, and active state from the linked inventory item instead.":
    "Επεξεργαστείτε το όνομα, την τιμή, τη μονάδα και την κατάσταση από το συνδεδεμένο είδος αποθέματος.",
  "Made in house": "Παρασκευάζεται εσωτερικά",
  "Enable this if sales should consume inventory components instead of finished stock.":
    "Ενεργοποιήστε το αν οι πωλήσεις πρέπει να καταναλώνουν συστατικά αποθέματος αντί για έτοιμο απόθεμα.",
  "After saving, use the Components tab to link the inventory items this product consumes.":
    "Μετά την αποθήκευση, χρησιμοποιήστε την καρτέλα Συστατικά για να συνδέσετε τα είδη αποθέματος που καταναλώνει αυτό το προϊόν.",
  "Optional code": "Προαιρετικός κωδικός",
  "Internal SKU or reference": "Εσωτερικός κωδικός ή αναφορά",
  "Default price": "Προεπιλεγμένη τιμή",
  "Default price (€)": "Προεπιλεγμένη τιμή (€)",
  "VAT (%)": "ΦΠΑ (%)",
  "Select VAT rate": "Επιλέξτε συντελεστή ΦΠΑ",
  "Select unit": "Επιλέξτε μονάδα",
  "Unit label": "Ετικέτα μονάδας",
  "Notes / description": "Σημειώσεις / περιγραφή",
  "Optional notes that appear when selecting the item":
    "Προαιρετικές σημειώσεις που εμφανίζονται κατά την επιλογή του στοιχείου",
  "Bundle items": "Στοιχεία πακέτου",
  "bundle items": "στοιχεία πακέτου",
  components: "συστατικά",
  "Catalog item sections": "Ενότητες στοιχείου καταλόγου",
  "Save this catalog item first, then return here to link the inventory components it consumes.":
    "Αποθηκεύστε πρώτα αυτό το στοιχείο καταλόγου και μετά επιστρέψτε εδώ για να συνδέσετε τα είδη αποθέματος που καταναλώνει.",
  "Save to catalog": "Αποθήκευση στον κατάλογο",

  // Customer Sale Dialog line items
  "Attach catalog items to keep totals and reporting in sync.":
    "Συνδέστε στοιχεία καταλόγου για να διατηρείτε τα σύνολα και τις αναφορές σε ευθυγράμμιση.",
  "Optional notes visible in reports":
    "Προαιρετικές σημειώσεις που εμφανίζονται στις αναφορές",
  "Line items": "Γραμμές πώλησης",
  "Order items": "Είδη παραγγελίας",
  "Sale items": "Είδη πώλησης",
  "Show details": "Εμφάνιση λεπτομερειών",
  "Hide details": "Απόκρυψη λεπτομερειών",
  "Choose products or services from your catalog. Totals update automatically.":
    "Επιλέξτε προϊόντα ή υπηρεσίες από τον κατάλογό σας. Τα σύνολα ενημερώνονται αυτόματα.",
  "Add item": "Προσθήκη γραμμής",
  "No catalog entries yet. Create them under Products & Services before recording sales.":
    "Δεν υπάρχουν ακόμα εγγραφές καταλόγου. Δημιουργήστε τις στις Προϊόντα & Υπηρεσίες πριν καταγράψετε πωλήσεις.",
  "Line {{index}}": "Γραμμή {{index}}",
  "Catalog item": "Στοιχείο καταλόγου",
  "Select item": "Επιλέξτε στοιχείο",
  "Unit price (€)": "Τιμή μονάδας (€)",
  "Discount (€)": "Έκπτωση (€)",
  "Item notes": "Σημειώσεις γραμμής",
  "Optional line item note": "Προαιρετική σημείωση γραμμής",
  "Line total": "Σύνολο γραμμής",
  "Sale total for {{customer}}": "Σύνολο πώλησης για {{customer}}",
  "Add at least one product or service":
    "Προσθέστε τουλάχιστον ένα προϊόν ή υπηρεσία",
  "Select a catalog item for line {{index}}":
    "Επιλέξτε στοιχείο καταλόγου για τη γραμμή {{index}}",
  "Quantity must be greater than zero (line {{index}})":
    "Η ποσότητα πρέπει να είναι μεγαλύτερη του μηδενός (γραμμή {{index}})",
  "Unit price must be valid (line {{index}})":
    "Η τιμή μονάδας πρέπει να είναι έγκυρη (γραμμή {{index}})",
  "Discount must be zero or positive (line {{index}})":
    "Η έκπτωση πρέπει να είναι μηδενική ή θετική (γραμμή {{index}})",
  "Invalid line item data": "Μη έγκυρα δεδομένα γραμμής",
  "Catalog item #{{id}}": "Στοιχείο καταλόγου #{{id}}",
  "+{{count}} more": "+{{count}} ακόμα",
  "No items": "Δεν υπάρχουν γραμμές",
  "Generate detailed business reports":
    "Δημιουργία λεπτομερών επιχειρηματικών αναφορών",
  "Comprehensive business intelligence and reporting":
    "Ολοκληρωμένη επιχειρηματική ευφυΐα και αναφορές",
  "Financial Reports": "Οικονομικές Αναφορές",
  "Complete financial overview and analysis":
    "Πλήρης οικονομική επισκόπηση και ανάλυση",
  "Profit and loss statements": "Καταστάσεις κερδών και ζημιών",
  "Cash flow analysis": "Ανάλυση ταμειακών ροών",
  "Balance sheets": "Ισολογισμοί",
  "Tax reports": "Φορολογικές αναφορές",
  "Sales Analytics": "Αναλύσεις Πωλήσεων",
  "Deep insights into your sales performance":
    "Βαθιές πληροφορίες για την απόδοση των πωλήσεών σας",
  "Sales by product/category": "Πωλήσεις ανά προϊόν/κατηγορία",
  "Time-based analysis": "Ανάλυση βάσει χρόνου",
  "Sales forecasting": "Πρόβλεψη πωλήσεων",
  "Performance metrics": "Μετρήσεις απόδοσης",
  "Detailed stock and inventory analysis":
    "Λεπτομερής ανάλυση αποθέματος και αποθήκης",
  "Stock valuation": "Αποτίμηση αποθέματος",
  "Product movement tracking": "Παρακολούθηση κίνησης προϊόντων",
  "ABC analysis": "Ανάλυση ABC",
  "Aging reports": "Αναφορές παλαίωσης",
  "Custom Reports": "Προσαρμοσμένες Αναφορές",
  "Build reports tailored to your needs":
    "Δημιουργήστε αναφορές προσαρμοσμένες στις ανάγκες σας",
  "Drag-and-drop report builder": "Δημιουργός αναφορών με μεταφορά και απόθεση",
  "Scheduled report generation": "Προγραμματισμένη δημιουργία αναφορών",
  "Multiple export formats": "Πολλαπλές μορφές εξαγωγής",
  "Email delivery automation": "Αυτοματοποίηση παράδοσης email",

  // Coming Soon Features
  "Shipping Management": "Διαχείριση Αποστολών",
  Appointments: "Ραντεβού",
  "Payment Processing": "Επεξεργασία Πληρωμών",

  // Platform Integrations
  "Platform Integrations": "Ενσωματώσεις Πλατφορμών",
  "Manage Airbnb and Booking.com connections":
    "Διαχείριση συνδέσεων Airbnb και Booking.com",
  "Manage Platform Integrations": "Διαχείριση Ενσωματώσεων Πλατφορμών",
  "Sync bookings automatically from Airbnb and Booking.com":
    "Αυτόματος συγχρονισμός κρατήσεων από Airbnb και Booking.com",
  "Sync All": "Συγχρονισμός Όλων",
  "Add Platform": "Προσθήκη Πλατφόρμας",
  "Platform Credentials": "Διαπιστευτήρια Πλατφόρμας",
  "Manage your platform API credentials and sync settings":
    "Διαχείριση διαπιστευτηρίων API πλατφόρμας και ρυθμίσεων συγχρονισμού",
  "No platforms connected": "Δεν υπάρχουν συνδεδεμένες πλατφόρμες",
  "Get started by adding your first platform integration":
    "Ξεκινήστε προσθέτοντας την πρώτη σας ενσωμάτωση πλατφόρμας",
  "Property/Hotel ID": "ID Ακινήτου/Ξενοδοχείου",
  "Sync Status": "Κατάσταση Συγχρονισμού",
  "Last Sync": "Τελευταίος Συγχρονισμός",
  "Sync History": "Ιστορικό Συγχρονισμού",
  "Recent synchronization activity": "Πρόσφατη δραστηριότητα συγχρονισμού",
  "No sync history available": "Δεν υπάρχει διαθέσιμο ιστορικό συγχρονισμού",
  "Bookings Synced": "Κρατήσεις Συγχρονισμένες",
  "Add Platform Credential": "Προσθήκη Διαπιστευτηρίου Πλατφόρμας",
  "Edit Platform Credential": "Επεξεργασία Διαπιστευτηρίου Πλατφόρμας",
  "Configure your platform API credentials and sync preferences":
    "Ρυθμίστε τα διαπιστευτήρια API πλατφόρμας και τις προτιμήσεις συγχρονισμού",
  "Credential Name": "Όνομα Διαπιστευτηρίου",
  "e.g., My Santorini Villa": "π.χ., Η Βίλα μου στη Σαντορίνη",
  "API Key": "Κλειδί API",
  "Enter Booking.com API key": "Εισάγετε το κλειδί API του Booking.com",
  "Leave blank to keep existing key":
    "Αφήστε κενό για να διατηρήσετε το υπάρχον κλειδί",
  "API Secret": "Μυστικό API",
  "Enter API secret (if required)": "Εισάγετε το μυστικό API (εάν απαιτείται)",
  "Hotel ID": "ID Ξενοδοχείου",
  "e.g., 123456": "π.χ., 123456",
  "Property ID": "ID Ακινήτου",
  "e.g., 12345678": "π.χ., 12345678",
  "iCal URL": "URL iCal",
  "Get this from your Airbnb calendar export settings":
    "Λάβετε αυτό από τις ρυθμίσεις εξαγωγής ημερολογίου Airbnb",
  "Enable automatic sync": "Ενεργοποίηση αυτόματου συγχρονισμού",
  "Sync Frequency (hours)": "Συχνότητα Συγχρονισμού (ώρες)",
  "Every 15 minutes": "Κάθε 15 λεπτά",
  "Every 30 minutes": "Κάθε 30 λεπτά",
  "Every hour": "Κάθε ώρα",
  "Every 2 hours": "Κάθε 2 ώρες",
  "Every 3 hours": "Κάθε 3 ώρες",
  "Every 6 hours": "Κάθε 6 ώρες",
  "Every 12 hours": "Κάθε 12 ώρες",
  "Once daily": "Μία φορά την ημέρα",
  "Once a day": "Μία φορά την ημέρα",
  "Failed to load platform credentials":
    "Αποτυχία φόρτωσης διαπιστευτηρίων πλατφόρμας",
  "Credential added successfully": "Το διαπιστευτήριο προστέθηκε επιτυχώς",
  "Credential updated successfully": "Το διαπιστευτήριο ενημερώθηκε επιτυχώς",
  "Failed to save credential": "Αποτυχία αποθήκευσης διαπιστευτηρίου",
  "Are you sure you want to delete this credential?":
    "Είστε βέβαιοι ότι θέλετε να διαγράψετε αυτό το διαπιστευτήριο;",
  "Credential deleted successfully": "Το διαπιστευτήριο διαγράφηκε επιτυχώς",
  "Failed to delete credential": "Αποτυχία διαγραφής διαπιστευτηρίου",
  "An unexpected error occurred. Please try again or refresh the page.":
    "Παρουσιάστηκε μη αναμενόμενο σφάλμα. Δοκιμάστε ξανά ή ανανεώστε τη σελίδα.",
  "Connection Test": "Δοκιμή Σύνδεσης",
  "Connection successful!": "Επιτυχής σύνδεση!",
  "Connection Failed": "Αποτυχία Σύνδεσης",
  "Unable to connect to platform": "Αδυναμία σύνδεσης με την πλατφόρμα",
  "Sync Started": "Ξεκίνησε Συγχρονισμός",
  "Syncing platforms...": "Συγχρονισμός πλατφορμών...",
  "Sync Failed": "Αποτυχία Συγχρονισμού",
  "Failed to start sync": "Αποτυχία έναρξης συγχρονισμού",

  // Gmail Integration
  "Gmail Integration": "Ενσωμάτωση Gmail",
  "Connect Gmail to automatically enrich booking data":
    "Συνδέστε το Gmail για αυτόματο εμπλουτισμό δεδομένων κράτησης",
  "Connect Gmail": "Σύνδεση Gmail",
  "Disconnect Gmail": "Αποσύνδεση Gmail",
  "Gmail connected": "Το Gmail συνδέθηκε",
  "Gmail not connected": "Το Gmail δεν είναι συνδεδεμένο",
  "Last Gmail sync": "Τελευταίος συγχρονισμός Gmail",
  "Sync Gmail Now": "Συγχρονισμός Gmail Τώρα",
  "Gmail Sync Settings": "Ρυθμίσεις Συγχρονισμού Gmail",
  "Sync Interval": "Διάστημα Συγχρονισμού",
  "Every 5 minutes": "Κάθε 5 λεπτά",
  Daily: "Ημερήσια",
  "Gmail Sync Interval": "Διάστημα Συγχρονισμού Gmail",
  "How often to check for new Airbnb confirmation emails":
    "Πόσο συχνά να ελέγχονται νέα email επιβεβαίωσης Airbnb",
  "Automatically sync Gmail": "Αυτόματος συγχρονισμός Gmail",
  "Enable automatic Gmail synchronization":
    "Ενεργοποίηση αυτόματου συγχρονισμού Gmail",
  "Gmail sync started": "Ξεκίνησε ο συγχρονισμός Gmail",
  "Syncing Gmail...": "Συγχρονισμός Gmail...",
  "Gmail sync completed": "Ολοκληρώθηκε ο συγχρονισμός Gmail",
  "Gmail synced successfully": "Το Gmail συγχρονίστηκε επιτυχώς",
  "Gmail sync failed": "Αποτυχία συγχρονισμού Gmail",
  "Failed to sync Gmail": "Αποτυχία συγχρονισμού Gmail",
  "Gmail disconnected successfully": "Το Gmail αποσυνδέθηκε επιτυχώς",
  "Failed to disconnect Gmail": "Αποτυχία αποσύνδεσης Gmail",
  "Are you sure you want to disconnect Gmail?":
    "Είστε σίγουροι ότι θέλετε να αποσυνδέσετε το Gmail;",
  "This will stop automatic email syncing.":
    "Αυτό θα σταματήσει τον αυτόματο συγχρονισμό email.",
  "emails processed": "emails επεξεργάστηκαν",
  "bookings enriched": "κρατήσεις εμπλουτίστηκαν",
  Connected: "Συνδεδεμένο",
  "Not connected": "Μη συνδεδεμένο",
  "Gmail Status": "Κατάσταση Gmail",
  "Interval updated": "Το διάστημα ενημερώθηκε",
  "Gmail sync interval updated successfully":
    "Το διάστημα συγχρονισμού Gmail ενημερώθηκε επιτυχώς",
  "Failed to update interval": "Αποτυχία ενημέρωσης διαστήματος",
  "Enriched from email": "Εμπλουτίστηκε από email",
  "How it works": "Πώς λειτουργεί",
  "Connect your Gmail account using Google OAuth":
    "Συνδέστε τον λογαριασμό Gmail σας χρησιμοποιώντας Google OAuth",
  "We'll scan for Airbnb confirmation emails automatically":
    "Θα σαρώνουμε αυτόματα τα email επιβεβαίωσης Airbnb",
  "Booking details are extracted and saved to your database":
    "Οι λεπτομέρειες κράτησης εξάγονται και αποθηκεύονται στη βάση δεδομένων σας",
  "All financial data, guest info, and dates are captured":
    "Όλα τα οικονομικά δεδομένα, οι πληροφορίες επισκεπτών και οι ημερομηνίες καταγράφονται",
  "Enter a friendly name (e.g., Downtown Apartment)":
    "Εισάγετε ένα φιλικό όνομα (π.χ., Διαμέρισμα Κέντρου)",
  "Hotel/Property ID": "ID Ξενοδοχείου/Ακινήτου",
  "iCal Feed URL": "URL Τροφοδοσίας iCal",
  "Enable Auto-Sync": "Ενεργοποίηση Αυτόματου Συγχρονισμού",
  "Loading bookings...": "Φόρτωση κρατήσεων...",
  "Test Connection": "Δοκιμή Σύνδεσης",
  "Test Credential": "Δοκιμή Διαπιστευτηρίου",
  "Edit Credential": "Επεξεργασία Διαπιστευτηρίου",
  "Delete Credential": "Διαγραφή Διαπιστευτηρίου",
  "Go back": "Επιστροφή",
  Refresh: "Ανανέωση",
  "Copy to clipboard": "Αντιγραφή στο πρόχειρο",
  "Previous month": "Προηγούμενος μήνας",
  "Next month": "Επόμενος μήνας",
  "Airbnb Integration": "Ενσωμάτωση Airbnb",
  "Airbnb Gmail Integration": "Ενσωμάτωση Airbnb Gmail",
  "Booking.com Integration": "Ενσωμάτωση Booking.com",
  "All Bookings": "Όλες οι Κρατήσεις",
  "Edit Booking.com Integration": "Επεξεργασία Ενσωμάτωσης Booking.com",
  "Add Booking.com Integration": "Προσθήκη Ενσωμάτωσης Booking.com",
  "Configure your Booking.com iCal feed settings":
    "Ρυθμίστε τις ρυθμίσεις τροφοδοσίας iCal του Booking.com",
  "Guest Information": "Πληροφορίες Επισκέπτη",
  "Booking Details": "Λεπτομέρειες Κράτησης",
  "Financial Details": "Οικονομικές Λεπτομέρειες",
  "Gmail Account": "Λογαριασμός Gmail",
  "Enter Booking.com hotel ID": "Εισάγετε το ID ξενοδοχείου Booking.com",
  "Enter iCal feed URL for calendar sync":
    "Εισάγετε το URL τροφοδοσίας iCal για συγχρονισμό ημερολογίου",
  "Get this from your Booking.com extranet under Calendar sync":
    "Αποκτήστε το από το extranet του Booking.com κάτω από Συγχρονισμός Ημερολογίου",
  "Manage Booking.com iCal connections":
    "Διαχείριση συνδέσεων iCal Booking.com",
  "No Booking.com integrations configured":
    "Δεν έχουν ρυθμιστεί ενσωματώσεις Booking.com",
  "Add a Booking.com iCal feed to sync your reservations":
    "Προσθέστε μια τροφοδοσία iCal Booking.com για συγχρονισμό των κρατήσεών σας",
  "Integration Name": "Όνομα Ενσωμάτωσης",
  "Sync Enabled": "Συγχρονισμός Ενεργός",
  "Last Used": "Τελευταία Χρήση",
  "Connect your Gmail account to automatically parse Airbnb booking confirmation emails":
    "Συνδέστε τον λογαριασμό Gmail σας για αυτόματη ανάλυση email επιβεβαίωσης κράτησης Airbnb",
  "Last sync": "Τελευταίος συγχρονισμός",
  "Sync Now": "Συγχρονισμός Τώρα",
  Disconnect: "Αποσύνδεση",
  "Accommodation Service": "Υπηρεσία Καταλυμάτων",
  "Manage your accommodation bookings and platform integrations":
    "Διαχείριση κρατήσεων καταλυμάτων και ενσωματώσεων πλατφόρμας",
  "Add Booking.com": "Προσθήκη Booking.com",
  "Enter environment tax": "Εισάγετε φόρο περιβάλλοντος",
  "Enter cleaning fee": "Εισάγετε τέλος καθαρισμού",
  "Enter service fee": "Εισάγετε τέλος υπηρεσίας",
  "Enter platform fee": "Εισάγετε τέλος πλατφόρμας",
  "Enter discount": "Εισάγετε έκπτωση",
  // Privacy Policy (Greek)
  "Privacy Policy": "Πολιτική Απορρήτου",
  "Last updated": "Τελευταία ενημέρωση",
  "November 7, 2025": "7 Νοεμβρίου 2025",
  Introduction: "Εισαγωγή",
  privacy_intro:
    "Η LM Korvin ('εμείς', 'μας' ή 'εταιρεία μας') λειτουργεί την πλατφόρμα επιχειρηματικής διαχείρισης LM Korvin. Αυτή η Πολιτική Απορρήτου εξηγεί πώς συλλέγουμε, χρησιμοποιούμε, αποκαλύπτουμε και προστατεύουμε τις πληροφορίες σας όταν χρησιμοποιείτε την υπηρεσία μας. Δεσμευόμαστε να προστατεύουμε το απόρρητό σας και να διαχειριζόμαστε τα δεδομένα σας με ανοιχτό και διαφανή τρόπο.",
  "Information We Collect": "Πληροφορίες που Συλλέγουμε",
  privacy_account_info:
    "Όταν δημιουργείτε λογαριασμό, συλλέγουμε το όνομα χρήστη, τη διεύθυνση email, τον κωδικό πρόσβασης (κρυπτογραφημένο), το όνομα του καταστήματος και το ΑΦΜ για σκοπούς επιχειρηματικής ταυτοποίησης.",
  "Business Data": "Επιχειρηματικά Δεδομένα",
  privacy_business_data:
    "Συλλέγουμε και αποθηκεύουμε επιχειρηματικές πληροφορίες που εισάγετε στο σύστημα, συμπεριλαμβανομένων λογαριασμών, αρχείων πωλήσεων, πληροφοριών προμηθευτών, δεδομένων πελατών, αποθέματος και κρατήσεων καταλυμάτων.",
  "Gmail API Data": "Δεδομένα Gmail API",
  privacy_gmail_data:
    "Όταν συνδέετε τον λογαριασμό Gmail σας για εμπλουτισμό δεδομένων κράτησης Airbnb, έχουμε πρόσβαση σε:",
  privacy_gmail_point_1:
    "Μεταδεδομένα email (θέμα, αποστολέας, ημερομηνία) μόνο από email επιβεβαίωσης Airbnb",
  privacy_gmail_point_2:
    "Περιεχόμενο email συγκεκριμένα από automated@airbnb.com και noreply@airbnb.com",
  privacy_gmail_point_3:
    "Tokens OAuth για διατήρηση ασφαλούς πρόσβασης στον λογαριασμό Gmail σας",
  "How We Use Your Information": "Πώς Χρησιμοποιούμε τις Πληροφορίες σας",
  privacy_usage_intro: "Χρησιμοποιούμε τις συλλεχθείσες πληροφορίες για:",
  privacy_usage_1:
    "Παροχή και διατήρηση της λειτουργικότητας της υπηρεσίας μας",
  privacy_usage_2:
    "Επεξεργασία και διαχείριση των επιχειρηματικών σας δεδομένων (λογαριασμοί, πωλήσεις, κρατήσεις)",
  privacy_usage_3:
    "Αυτόματος εμπλουτισμός αρχείων κράτησης Airbnb με πληροφορίες επισκεπτών από email επιβεβαίωσης",
  privacy_usage_4: "Πιστοποίηση χρηστών και ασφάλεια λογαριασμών",
  privacy_usage_5:
    "Βελτίωση της υπηρεσίας μας με βάση μοτίβα χρήσης και σχόλια χρηστών",
  "Gmail API Specific Use": "Συγκεκριμένη Χρήση Gmail API",
  privacy_gmail_specific:
    "Η πρόσβαση στο Gmail API χρησιμοποιείται αποκλειστικά για τον ακόλουθο περιορισμένο σκοπό:",
  privacy_gmail_use_1:
    "Ανάγνωση email επιβεβαίωσης Airbnb για εξαγωγή λεπτομερειών κράτησης (όνομα επισκέπτη, κωδικός επιβεβαίωσης, ημερομηνίες, τιμές)",
  privacy_gmail_use_2:
    "Αντιστοίχιση εξαγόμενων δεδομένων με υπάρχουσες κρατήσεις στον λογαριασμό LM Korvin σας",
  privacy_gmail_use_3:
    "Εμπλουτισμός αρχείων κράτησης με πλήρεις πληροφορίες επισκεπτών και πληρωμών",
  privacy_gmail_use_4:
    "Σήμανση επεξεργασμένων email για αποφυγή διπλής επεξεργασίας",
  privacy_gmail_no_share:
    "ΔΕΝ διαβάζουμε, αποθηκεύουμε ή επεξεργαζόμαστε email εκτός από email επιβεβαίωσης Airbnb. Τα δεδομένα Gmail σας ΠΟΤΕ δεν κοινοποιούνται σε τρίτους, δεν χρησιμοποιούνται για διαφήμιση ή δεν μεταφέρονται σε άλλες υπηρεσίες.",
  "Data Storage and Security": "Αποθήκευση και Ασφάλεια Δεδομένων",
  privacy_security_intro:
    "Εφαρμόζουμε κατάλληλα τεχνικά και οργανωτικά μέτρα για την προστασία των δεδομένων σας:",
  privacy_security_1:
    "Όλοι οι κωδικοί πρόσβασης κρυπτογραφούνται χρησιμοποιώντας τον αλγόριθμο bcrypt",
  privacy_security_2:
    "Τα tokens OAuth του Gmail αποθηκεύονται με ασφάλεια και κρυπτογραφούνται στη βάση δεδομένων μας",
  privacy_security_3:
    "Κρυπτογράφηση SSL/TLS για όλη τη μετάδοση δεδομένων μεταξύ του προγράμματος περιήγησης και των διακομιστών μας",
  privacy_security_4:
    "Έλεγχοι πρόσβασης και μηχανισμοί πιστοποίησης για πρόληψη μη εξουσιοδοτημένης πρόσβασης",
  "Data Retention": "Διατήρηση Δεδομένων",
  privacy_retention_intro: "Διατηρούμε τα δεδομένα σας ως εξής:",
  privacy_retention_1:
    "Επιχειρηματικά δεδομένα: Διατηρούνται όσο ο λογαριασμός σας είναι ενεργός",
  privacy_retention_2:
    "Tokens OAuth Gmail: Διατηρούνται μέχρι να αποσυνδέσετε την ενσωμάτωση Gmail",
  privacy_retention_3:
    "Μεταδεδομένα επεξεργασμένων email: Διατηρούνται για πρόληψη διπλής επεξεργασίας και διατήρηση ιστορικού συγχρονισμού",
  "Your Rights (GDPR)": "Τα Δικαιώματά σας (GDPR)",
  privacy_rights_intro:
    "Σύμφωνα με το GDPR και τους ισχύοντες νόμους προστασίας δεδομένων, έχετε τα ακόλουθα δικαιώματα:",
  "Right to Access": "Δικαίωμα Πρόσβασης",
  privacy_right_access:
    "Μπορείτε να ζητήσετε αντίγραφο των προσωπικών δεδομένων που κατέχουμε για εσάς",
  "Right to Rectification": "Δικαίωμα Διόρθωσης",
  privacy_right_rectification:
    "Μπορείτε να ζητήσετε διόρθωση ανακριβών ή ελλιπών δεδομένων",
  "Right to Erasure": "Δικαίωμα Διαγραφής",
  privacy_right_erasure:
    "Μπορείτε να ζητήσετε διαγραφή των προσωπικών σας δεδομένων (δικαίωμα στη λήθη)",
  "Right to Data Portability": "Δικαίωμα Φορητότητας Δεδομένων",
  privacy_right_portability:
    "Μπορείτε να ζητήσετε τα δεδομένα σας σε δομημένη, μηχανικά αναγνώσιμη μορφή",
  "Right to Withdraw Consent": "Δικαίωμα Ανάκλησης Συναίνεσης",
  privacy_right_withdraw:
    "Μπορείτε να αποσυνδέσετε την ενσωμάτωση Gmail ανά πάσα στιγμή από τις Ρυθμίσεις Πλατφόρμας, που θα ανακαλέσει την πρόσβασή μας στα δεδομένα Gmail σας",
  "Third-Party Services": "Υπηρεσίες Τρίτων",
  privacy_third_party_intro:
    "Η υπηρεσία μας ενσωματώνεται με τις ακόλουθες υπηρεσίες τρίτων:",
  privacy_third_party_gmail:
    "Χρησιμοποιείται αποκλειστικά για ανάγνωση email επιβεβαίωσης Airbnb για εμπλουτισμό κράτησης. Υπόκειται στην Πολιτική Απορρήτου της Google και στην Πολιτική Δεδομένων Χρήστη Υπηρεσιών API.",
  privacy_third_party_platforms:
    "Συγχρονίζουμε δεδομένα κράτησης από αυτές τις πλατφόρμες μέσω iCal feeds. Δεν κοινοποιούμε τα δεδομένα σας σε αυτές τις πλατφόρμες.",
  "Children's Privacy": "Απόρρητο Παιδιών",
  privacy_children:
    "Η υπηρεσία μας δεν προορίζεται για άτομα κάτω των 18 ετών. Δεν συλλέγουμε εν γνώσει προσωπικές πληροφορίες από παιδιά.",
  "Changes to This Privacy Policy": "Αλλαγές σε αυτήν την Πολιτική Απορρήτου",
  privacy_changes:
    "Ενδέχεται να ενημερώσουμε αυτήν την Πολιτική Απορρήτου κατά καιρούς. Θα σας ειδοποιήσουμε για τυχόν αλλαγές ενημερώνοντας την ημερομηνία 'Τελευταία ενημέρωση'. Η συνεχής χρήση της υπηρεσίας μετά από αλλαγές συνιστά αποδοχή της ενημερωμένης πολιτικής.",
  "Contact Us": "Επικοινωνήστε μαζί μας",
  privacy_contact_intro:
    "Εάν έχετε ερωτήσεις σχετικά με αυτήν την Πολιτική Απορρήτου ή επιθυμείτε να ασκήσετε τα δικαιώματά σας για τα δεδομένα, επικοινωνήστε μαζί μας:",
  "All rights reserved": "Με την επιφύλαξη παντός δικαιώματος",
  "Google API Services User Data Policy":
    "Πολιτική Δεδομένων Χρήστη Υπηρεσιών API Google",
  privacy_google_api_policy:
    "Η χρήση πληροφοριών που λαμβάνονται από τα Google APIs από το LM Korvin συμμορφώνεται με την Πολιτική Δεδομένων Χρήστη Υπηρεσιών API της Google, συμπεριλαμβανομένων των απαιτήσεων Περιορισμένης Χρήσης.",
  "View Google API Services User Data Policy":
    "Προβολή Πολιτικής Δεδομένων Χρήστη Υπηρεσιών API Google",

  // Command Palette (Greek)
  Search: "Αναζήτηση",
  "Search for actions, pages, and more...":
    "Αναζήτηση για ενέργειες, σελίδες και άλλα...",
  "Recent Searches": "Πρόσφατες Αναζητήσεις",
  "No results found": "Δεν βρέθηκαν αποτελέσματα",
  "Try a different search term": "Δοκιμάστε έναν διαφορετικό όρο αναζήτησης",
  Navigate: "Πλοήγηση",
  Select: "Επιλογή",
  "Quick Actions": "Γρήγορες Ενέργειες",
  results: "αποτελέσματα",
  "View overview and statistics": "Προβολή επισκόπησης και στατιστικών",
  "Manage accommodation bookings": "Διαχείριση κρατήσεων καταλυμάτων",
  "Track sales and revenue": "Παρακολούθηση πωλήσεων και εσόδων",
  "Manage expenses and bills": "Διαχείριση εξόδων και λογαριασμών",
  "Manage suppliers and vendors": "Διαχείριση προμηθευτών",
  "Create and track purchase orders":
    "Δημιουργία και παρακολούθηση παραγγελιών",
  "View business reports": "Προβολή επιχειρηματικών αναφορών",
  "Configure application settings": "Διαμόρφωση ρυθμίσεων εφαρμογής",
  "Create a new booking": "Δημιουργία νέας κράτησης",
  "Record a new sale": "Καταγραφή νέας πώλησης",
  "Record a new expense": "Καταγραφή νέου εξόδου",
  "Add a new supplier": "Προσθήκη νέου προμηθευτή",
  "Add a new inventory item": "Προσθήκη νέου είδους αποθέματος",
  "Create a new purchase order": "Δημιουργία νέας παραγγελίας",

  // Inventory & Suppliers (Greek)
  Inventory: "Αποθήκη",
  // removed duplicate: "Inventory Management"
  "Suppliers & Orders": "Προμηθευτές & Παραγγελίες",
  "Manage suppliers and purchase orders":
    "Διαχείριση προμηθευτών και παραγγελιών",
  "Track and manage your inventory items, stock levels, and suppliers":
    "Παρακολούθηση και διαχείριση αποθεμάτων, επιπέδων αποθήκης και προμηθευτών",
  "Manage inventory items, stock levels, and get low-stock alerts":
    "Διαχείριση αποθεμάτων, επιπέδων αποθήκης και ειδοποιήσεων χαμηλού αποθέματος",
  // removed duplicate: Suppliers
  "Supplier Management": "Διαχείριση Προμηθευτών",
  "Manage your suppliers and vendor relationships":
    "Διαχειριστείτε τους προμηθευτές και τις σχέσεις με τους προμηθευτές σας",
  "Add Supplier": "Προσθήκη Προμηθευτή",
  // removed duplicate: "Edit Supplier"
  "Supplier Details": "Στοιχεία Προμηθευτή",
  "Supplier Code": "Κωδικός Προμηθευτή",
  "Supplier Name": "Όνομα Προμηθευτή",
  Financial: "Οικονομικά",
  People: "Άτομα",
  "Update supplier information and contacts":
    "Ενημέρωση στοιχείων και επαφών προμηθευτή",
  "Add a new supplier to manage your inventory sources":
    "Προσθέστε νέο προμηθευτή για διαχείριση πηγών αποθέματος",
  "Add contact people for this supplier":
    "Προσθέστε άτομα επικοινωνίας για αυτόν τον προμηθευτή",
  "No contacts added yet": "Δεν έχουν προστεθεί επαφές ακόμα",
  "Click 'Add Contact' to add supplier contacts":
    "Κάντε κλικ στο 'Προσθήκη Επαφής' για να προσθέσετε επαφές",
  "Loading contacts...": "Φόρτωση επαφών...",
  "e.g., Sales Manager": "π.χ., Υπεύθυνος Πωλήσεων",
  "EUR - Euro": "EUR - Ευρώ",
  "USD - US Dollar": "USD - Δολάριο ΗΠΑ",
  "GBP - British Pound": "GBP - Βρετανική Λίρα",
  Information: "Πληροφορίες",
  "Bank Details": "Τραπεζικά Στοιχεία",
  "Legal Name": "Επωνυμία",
  "Tax Office": "Δ.Ο.Υ.",
  "Competent GEMI Service": "Αρμόδια Υπηρεσία ΓΕΜΗ",
  "Supplier Type": "Τύπος Προμηθευτή",
  "Payment Terms": "Όροι Πληρωμής",
  "Payment Terms (Days)": "Όροι Πληρωμής (Ημέρες)",
  // removed duplicate: "Payment Method"
  "Credit Limit": "Πιστωτικό Όριο",
  Currency: "Νόμισμα",
  "Bank Name": "Τράπεζα",
  "Bank IBAN": "IBAN Τράπεζας",
  Rating: "Αξιολόγηση",
  Website: "Ιστοσελίδα",
  Mobile: "Κινητό",
  "Supplier Contacts": "Επαφές Προμηθευτή",
  "Add Contact": "Προσθήκη Επαφής",
  "Contact Name": "Όνομα Επαφής",
  "Contact Role": "Ρόλος Επαφής",
  "Primary Contact": "Κύρια Επαφή",
  Primary: "Κύρια",
  Secondary: "Δευτερεύουσα",
  Greece: "Ελλάδα",
  "Contact name": "Όνομα επαφής",
  "Enter supplier name": "Εισάγετε όνομα προμηθευτή",
  "Enter legal/registered name if different": "Εισάγετε επωνυμία αν διαφέρει",
  "Enter any additional notes": "Εισάγετε τυχόν πρόσθετες σημειώσεις",
  "Enter mobile number": "Εισάγετε αριθμό κινητού",
  "Enter credit limit": "Εισάγετε πιστωτικό όριο",
  "Enter bank name": "Εισάγετε όνομα τράπεζας",
  "Enter IBAN": "Εισάγετε IBAN",
  "No suppliers yet": "Δεν υπάρχουν προμηθευτές",
  "Add your first supplier to get started":
    "Προσθέστε τον πρώτο προμηθευτή για να ξεκινήσετε",
  "Search suppliers...": "Αναζήτηση προμηθευτών...",
  "Search suppliers (name, code, email, tax ID)...":
    "Αναζήτηση προμηθευτών (όνομα, κωδικός, email, ΑΦΜ)...",
  goods: "Αγαθά",
  services: "Μόνο Υπηρεσίες",
  both: "Αγαθά & Υπηρεσίες",
  // Supplier Type enum values (Greek)
  Manufacturer: "Κατασκευαστής",
  Distributor: "Διανομέας",
  Wholesaler: "Χονδρέμπορος",
  Retailer: "Λιανοπωλητής",
  "Service Provider": "Πάροχος Υπηρεσιών",
  Other: "Άλλο",
  // Payment Terms enum values (Greek)
  Immediate: "Άμεσα",
  "Net 7 days": "7 ημέρες",
  "Net 15 days": "15 ημέρες",
  "Net 30 days": "30 ημέρες",
  "Net 45 days": "45 ημέρες",
  "Net 60 days": "60 ημέρες",
  "Net 90 days": "90 ημέρες",
  Custom: "Προσαρμοσμένο",
  bank_transfer: "Τραπεζική Μεταφορά",
  cash: "Μετρητά",
  check: "Επιταγή",
  credit_card: "Πιστωτική Κάρτα",
  other: "Άλλο",
  "Supplier saved": "Ο προμηθευτής αποθηκεύτηκε",
  // removed duplicate: "Supplier deleted"
  "Supplier deleted successfully": "Ο προμηθευτής διαγράφηκε επιτυχώς",
  "Supplier updated successfully": "Ο προμηθευτής ενημερώθηκε επιτυχώς",
  "Supplier added successfully": "Ο προμηθευτής προστέθηκε επιτυχώς",
  "Failed to delete supplier": "Αποτυχία διαγραφής προμηθευτή",
  "Failed to update supplier": "Αποτυχία ενημέρωσης προμηθευτή",
  "Failed to add supplier": "Αποτυχία προσθήκης προμηθευτή",
  "Cannot delete supplier": "Αδυναμία διαγραφής προμηθευτή",
  "Supplier has linked items or orders":
    "Ο προμηθευτής έχει συνδεδεμένα είδη ή παραγγελίες",
  "A supplier with this name already exists":
    "Υπάρχει ήδη προμηθευτής με αυτό το όνομα",
  "A supplier with this Tax ID already exists":
    "Υπάρχει ήδη προμηθευτής με αυτό το ΑΦΜ",

  // Inventory Items (Greek)
  "Inventory Items": "Είδη Αποθήκης",
  "Add Item": "Προσθήκη Είδους",
  "Edit Item": "Επεξεργασία Είδους",
  "Item Details": "Στοιχεία Είδους",
  SKU: "Κωδικός SKU",
  Barcode: "Barcode",
  "Item Name": "Όνομα Είδους",
  Description: "Περιγραφή",
  // removed duplicate: Category
  // removed duplicate: Unit
  "Cost Price": "Τιμή Κόστους",
  "Selling Price": "Τιμή Πώλησης",
  "Wholesale Price": "Τιμή Χονδρικής",
  "Current Stock": "Τρέχον Απόθεμα",
  "Recorded Stock": "Καταγεγραμμένο Απόθεμα",
  "Stock Count": "Καταμέτρηση Αποθέματος",
  "Count Stock": "Καταμέτρηση Αποθέματος",
  "Counted Quantity": "Καταμετρημένη Ποσότητα",
  "Reconcile Count": "Συμφωνία Καταμέτρησης",
  "Reconcile physical stock with recorded inventory":
    "Συμφωνία φυσικού αποθέματος με το καταγεγραμμένο απόθεμα",
  "Counted quantity must be zero or greater":
    "Η καταμετρημένη ποσότητα πρέπει να είναι μηδέν ή μεγαλύτερη",
  "Stock count reconciled successfully":
    "Η καταμέτρηση αποθέματος συμφωνήθηκε επιτυχώς",
  "Failed to reconcile stock count":
    "Αποτυχία συμφωνίας καταμέτρησης αποθέματος",
  "Reserved Stock": "Δεσμευμένο Απόθεμα",
  "Minimum Stock": "Ελάχιστο Απόθεμα",
  "Reorder Point": "Σημείο Αναπαραγγελίας",
  "Reorder Quantity": "Ποσότητα Αναπαραγγελίας",
  "Primary Supplier": "Κύριος Προμηθευτής",
  Location: "Τοποθεσία",
  "Weight (kg)": "Βάρος (kg)",
  "Track Stock": "Παρακολούθηση Αποθέματος",
  "Allow Negative Stock": "Επιτρέπεται Αρνητικό Απόθεμα",
  "No inventory items yet": "Δεν υπάρχουν είδη αποθήκης",
  "Add your first inventory item to get started":
    "Προσθέστε το πρώτο είδος αποθήκης για να ξεκινήσετε",
  "Search inventory...": "Αναζήτηση αποθήκης...",
  "Low Stock Items": "Είδη με Χαμηλό Απόθεμα",
  "Items below reorder point": "Είδη κάτω από το σημείο αναπαραγγελίας",
  "All items are sufficiently stocked": "Όλα τα είδη έχουν επαρκές απόθεμα",
  Shortage: "Έλλειμμα",
  "Item saved": "Το είδος αποθηκεύτηκε",
  "Item deleted": "Το είδος διαγράφηκε",
  "Cannot delete item": "Αδυναμία διαγραφής είδους",
  "Item has linked products or orders":
    "Το είδος έχει συνδεδεμένα προϊόντα ή παραγγελίες",

  // Stock Movements (Greek)
  "Stock Movements": "Κινήσεις Αποθέματος",
  "Stock History": "Ιστορικό Αποθέματος",
  "Add Movement": "Προσθήκη Κίνησης",
  "Movement Type": "Τύπος Κίνησης",
  "Stock In": "Είσοδος Αποθέματος",
  "Stock Out": "Έξοδος Αποθέματος",
  Adjustment: "Προσαρμογή",
  Transfer: "Μεταφορά",
  Sale: "Πώληση",
  Return: "Επιστροφή",
  Damaged: "Κατεστραμμένο",
  Expired: "Ληγμένο",
  "Initial Stock": "Αρχικό Απόθεμα",
  "Stock Before": "Απόθεμα Πριν",
  "Stock After": "Απόθεμα Μετά",
  "Unit Cost": "Κόστος Μονάδας",
  "Reference Type": "Τύπος Αναφοράς",
  "Reference ID": "ID Αναφοράς",
  "Batch Number": "Αριθμός Παρτίδας",
  "Expiry Date": "Ημερομηνία Λήξης",
  "Movement recorded": "Η κίνηση καταγράφηκε",
  "Insufficient stock": "Ανεπαρκές απόθεμα",

  // Inventory Categories (Greek)
  Categories: "Κατηγορίες",
  "Add Category": "Προσθήκη Κατηγορίας",
  "Edit Category": "Επεξεργασία Κατηγορίας",
  "Category Name": "Όνομα Κατηγορίας",
  "Parent Category": "Γονική Κατηγορία",
  "Sort Order": "Σειρά Ταξινόμησης",
  "No categories yet": "Δεν υπάρχουν κατηγορίες",
  "Category saved": "Η κατηγορία αποθηκεύτηκε",
  "Category deleted": "Η κατηγορία διαγράφηκε",

  // Purchase Orders (Greek)
  // removed duplicate: "Purchase Orders"
  "Purchase Order": "Παραγγελία",
  "Add Purchase Order": "Προσθήκη Παραγγελίας",
  "Edit Purchase Order": "Επεξεργασία Παραγγελίας",
  "Order Number": "Αριθμός Παραγγελίας",
  "Order Date": "Ημερομηνία Παραγγελίας",
  "Expected Date": "Αναμενόμενη Ημερομηνία",
  "Received Date": "Ημερομηνία Παραλαβής",
  "Order Status": "Κατάσταση Παραγγελίας",
  Draft: "Πρόχειρο",
  // removed duplicate: Pending
  Approved: "Εγκεκριμένη",
  Ordered: "Παραγγέλθηκε",
  "Partial Delivery": "Μερική Παράδοση",
  Received: "Παραλήφθηκε",
  // removed duplicate: Cancelled
  Closed: "Κλειστή",
  Subtotal: "Υποσύνολο",
  "Tax Amount": "Ποσό Φόρου",
  "Shipping Cost": "Κόστος Αποστολής",
  "Discount Amount": "Ποσό Έκπτωσης",
  // removed duplicate: Total
  // removed duplicate: "Payment Status"
  // removed duplicate: Unpaid
  // removed duplicate: "Partially Paid"
  // removed duplicate: Paid
  "Order Items": "Είδη Παραγγελίας",
  "Add Order Item": "Προσθήκη Είδους",
  "Quantity Ordered": "Ποσότητα Παραγγελίας",
  "Quantity Received": "Ποσότητα Παραλαβής",
  "Unit Price": "Τιμή Μονάδας",
  "Discount %": "Έκπτωση %",
  "Tax Rate": "Συντελεστής ΦΠΑ",
  "Line Total": "Σύνολο Γραμμής",
  "Receive Items": "Παραλαβή Ειδών",
  "Receive Delivery": "Παραλαβή Παράδοσης",
  "Receipt Number": "Αριθμός Παραστατικού",
  "No purchase orders yet": "Δεν υπάρχουν παραγγελίες",
  "Order saved": "Η παραγγελία αποθηκεύτηκε",
  "Order cancelled": "Η παραγγελία ακυρώθηκε",
  "Items received": "Τα είδη παραλήφθηκαν",
  "Cannot receive more than ordered":
    "Δεν είναι δυνατή η παραλαβή περισσότερων από τα παραγγελμένα",
  "Shipping Address": "Διεύθυνση Αποστολής",
  "Internal Notes": "Εσωτερικές Σημειώσεις",
  "Approve Order": "Έγκριση Παραγγελίας",
  "Mark as Ordered": "Σήμανση ως Παραγγέλθηκε",

  // Product Components (BOM) (Greek)
  Components: "Συστατικά",
  "Product Components": "Συστατικά Προϊόντος",
  "Inventory Components": "Συστατικά Αποθήκης",
  "Bill of Materials": "Λογαριασμός Υλικών",
  "Link inventory items to this product":
    "Συνδέστε είδη αποθήκης με αυτό το προϊόν",
  "Add Component": "Προσθήκη Συστατικού",
  "Remove Component": "Αφαίρεση Συστατικού",
  "Quantity Required": "Απαιτούμενη Ποσότητα",
  "Waste %": "Φύρα %",
  "Component Cost": "Κόστος Συστατικού",
  "Total Component Cost": "Συνολικό Κόστος Συστατικών",
  "No components linked": "Δεν υπάρχουν συνδεδεμένα συστατικά",
  "Component added": "Το συστατικό προστέθηκε",
  "Component removed": "Το συστατικό αφαιρέθηκε",
  "Components saved": "Τα συστατικά αποθηκεύτηκαν",
  "Used in Products": "Χρησιμοποιείται σε Προϊόντα",
  "This inventory item is used in the following products":
    "Αυτό το είδος αποθήκης χρησιμοποιείται στα ακόλουθα προϊόντα",

  // Purchase Orders Service - Additional translations (Greek)
  "Manage supplier orders and receiving":
    "Διαχείριση παραγγελιών προμηθευτών και παραλαβής",
  "New Order": "Νέα Παραγγελία",
  "Not submitted": "Δεν υποβλήθηκε",
  "Pending/Approved": "Εκκρεμεί/Εγκρίθηκε",
  "Awaiting order": "Αναμονή παραγγελίας",
  "Ordered/Partial": "Παραγγέλθηκε/Μερική",
  "Awaiting delivery": "Αναμονή παράδοσης",
  // removed duplicate: Completed
  "Pending Value": "Εκκρεμής Αξία",
  "Outstanding orders": "Ανοιχτές παραγγελίες",
  "Loading purchase orders...": "Φόρτωση παραγγελιών...",
  "Failed to load purchase orders. Please try again.":
    "Αποτυχία φόρτωσης παραγγελιών. Παρακαλώ δοκιμάστε ξανά.",
  "All Purchase Orders": "Όλες οι Παραγγελίες",
  "Active Orders": "Ενεργές Παραγγελίες",
  "Pending delivery": "Εκκρεμεί παράδοση",
  "Completed orders": "Ολοκληρωμένες παραγγελίες",

  // Purchase Orders Table - Additional translations (Greek)
  "Search orders...": "Αναζήτηση παραγγελιών...",
  "All Statuses": "Όλες οι Καταστάσεις",
  "All Suppliers": "Όλοι οι Προμηθευτές",
  Partial: "Μερική",
  "Order #": "Αρ. Παρ.",
  // removed duplicate: Supplier
  // removed duplicate: Date
  // removed duplicate: Items
  // removed duplicate: Status
  // removed duplicate: Actions
  "Open menu": "Άνοιγμα μενού",
  // removed duplicate: "View Details"
  // removed duplicate: Edit
  "Submit for Approval": "Υποβολή για Έγκριση",
  Approve: "Έγκριση",
  // removed duplicate: Delete
  "Cancel Order": "Ακύρωση Παραγγελίας",
  Orders: "Παραγγελίες",
  orders: "παραγγελίες",
  "Delete Purchase Order?": "Διαγραφή Παραγγελίας;",
  "Cancel Purchase Order?": "Ακύρωση Παραγγελίας;",
  "No orders match your filters":
    "Καμία παραγγελία δεν ταιριάζει με τα φίλτρα σας",
  "No purchase orders yet. Create your first order!":
    "Δεν υπάρχουν παραγγελίες. Δημιουργήστε την πρώτη σας παραγγελία!",
  "Purchase order deleted successfully": "Η παραγγελία διαγράφηκε με επιτυχία",
  "Purchase order cancelled successfully": "Η παραγγελία ακυρώθηκε με επιτυχία",
  "Failed to delete purchase order. Please try again.":
    "Αποτυχία διαγραφής παραγγελίας. Παρακαλώ δοκιμάστε ξανά.",
  "Order status updated successfully":
    "Η κατάσταση της παραγγελίας ενημερώθηκε με επιτυχία",
  "Failed to update order status. Please try again.":
    "Αποτυχία ενημέρωσης κατάστασης παραγγελίας. Παρακαλώ δοκιμάστε ξανά.",
  "Change status": "Αλλαγή κατάστασης",
  "Change payment status": "Αλλαγή κατάστασης πληρωμής",
  "Payment status updated successfully":
    "Η κατάσταση πληρωμής ενημερώθηκε με επιτυχία",
  "Failed to update payment status. Please try again.":
    "Αποτυχία ενημέρωσης κατάστασης πληρωμής. Παρακαλώ δοκιμάστε ξανά.",

  // Purchase Order Dialog - Additional translations (Greek)
  "View Purchase Order": "Προβολή Παραγγελίας",
  "New Purchase Order": "Νέα Παραγγελία",
  Order: "Παραγγελία",
  "Create a new purchase order to suppliers":
    "Δημιουργία νέας παραγγελίας σε προμηθευτές",
  // removed duplicate: "Basic Info"
  Shipping: "Αποστολή",
  // removed duplicate: "Select supplier"
  "Expected Delivery": "Αναμενόμενη Παράδοση",
  // removed duplicate: "Supplier Details"
  // removed duplicate: Name
  // removed duplicate: Phone
  // removed duplicate: "Tax ID"
  "Notes visible to supplier": "Σημειώσεις ορατές στον προμηθευτή",
  "Internal notes (not visible to supplier)":
    "Εσωτερικές σημειώσεις (μη ορατές στον προμηθευτή)",
  // removed duplicate: "Add Item"
  "Search inventory items...": "Αναζήτηση ειδών αποθήκης...",
  "No items added yet. Search and add items above.":
    "Δεν υπάρχουν είδη ακόμα. Αναζητήστε και προσθέστε είδη παραπάνω.",
  Item: "Είδος",
  Qty: "Ποσ.",
  // removed duplicate: Price
  "VAT %": "ΦΠΑ %",
  Tax: "Φόρος",
  Discount: "Έκπτωση",
  "Delivery address": "Διεύθυνση παράδοσης",
  "Delivery location": "Τοποθεσία παράδοσης",
  "Select method": "Επιλέξτε τρόπο",
  // removed duplicate: Cash
  "Credit Card": "Πιστωτική Κάρτα",
  Check: "Επιταγή",
  Credit: "Πίστωση",
  "Order Discount": "Έκπτωση Παραγγελίας",
  "Payment Summary": "Σύνοψη Πληρωμής",
  "Order Total": "Σύνολο Παραγγελίας",
  Close: "Κλείσιμο",
  "Update Order": "Ενημέρωση Παραγγελίας",
  "Create Order": "Δημιουργία Παραγγελίας",
  "Validation Error": "Σφάλμα Επικύρωσης",
  "Please select a supplier": "Παρακαλώ επιλέξτε προμηθευτή",
  "Please add at least one item": "Παρακαλώ προσθέστε τουλάχιστον ένα είδος",
  "Purchase order updated successfully": "Η παραγγελία ενημερώθηκε με επιτυχία",
  "Purchase order created successfully":
    "Η παραγγελία δημιουργήθηκε με επιτυχία",
  "Failed to save purchase order. Please try again.":
    "Αποτυχία αποθήκευσης παραγγελίας. Παρακαλώ δοκιμάστε ξανά.",

  // Receive Items Dialog - Additional translations (Greek)
  "Record received items from this purchase order":
    "Καταγραφή παραληφθέντων ειδών από αυτή την παραγγελία",
  "All items in this order have been fully received.":
    "Όλα τα είδη σε αυτή την παραγγελία έχουν παραληφθεί πλήρως.",
  "Clear All": "Καθαρισμός Όλων",
  "Receive All Remaining": "Παραλαβή Όλων των Υπολοίπων",
  // removed duplicate: Remaining
  "To Receive": "Προς Παραλαβή",
  "Receipt Notes": "Σημειώσεις Παραλαβής",
  "Notes about this receipt (optional)":
    "Σημειώσεις για αυτή την παραλαβή (προαιρετικό)",
  "Receipt Summary": "Σύνοψη Παραλαβής",
  "Items to receive": "Είδη προς παραλαβή",
  items: "είδη",
  "Total quantity": "Συνολική ποσότητα",
  "After receiving": "Μετά την παραλαβή",
  "Order Complete": "Ολοκλήρωση Παραγγελίας",
  "Partial Receipt": "Μερική Παραλαβή",
  "Processing...": "Επεξεργασία...",
  "Please enter quantities to receive":
    "Παρακαλώ εισάγετε ποσότητες προς παραλαβή",
  "All items received. Order completed!":
    "Όλα τα είδη παραλήφθηκαν. Η παραγγελία ολοκληρώθηκε!",
  "Items received successfully": "Τα είδη παραλήφθηκαν με επιτυχία",
  "Failed to receive items. Please try again.":
    "Αποτυχία παραλαβής ειδών. Παρακαλώ δοκιμάστε ξανά.",
  "Failed to load order details": "Αποτυχία φόρτωσης στοιχείων παραγγελίας",

  // Product Components Manager - Additional translations (Greek)
  "Bill of Materials (BOM)": "Λογαριασμός Υλικών (BOM)",
  "Link inventory items as components of this product to track material costs and calculate profit margins.":
    "Συνδέστε είδη αποθήκης ως συστατικά αυτού του προϊόντος για παρακολούθηση κόστους υλικών και υπολογισμό περιθωρίων κέρδους.",
  Stock: "Απόθεμα",
  "No inventory items found matching your search.":
    "Δεν βρέθηκαν είδη αποθήκης που να ταιριάζουν με την αναζήτησή σας.",
  "No components added yet.": "Δεν έχουν προστεθεί συστατικά ακόμα.",
  "Search and add inventory items as components above.":
    "Αναζητήστε και προσθέστε είδη αποθήκης ως συστατικά παραπάνω.",
  // removed duplicate: "Unit Cost"
  "Low stock": "Χαμηλό απόθεμα",
  "Cost Summary": "Σύνοψη Κόστους",
  "Gross Profit": "Μικτό Κέρδος",
  "Profit Margin": "Περιθώριο Κέρδους",
  "Low margin": "Χαμηλό περιθώριο",
  "Remove Component?": "Αφαίρεση Συστατικού;",
  "This will remove the component from this product. This action cannot be undone.":
    "Αυτό θα αφαιρέσει το συστατικό από αυτό το προϊόν. Αυτή η ενέργεια δεν μπορεί να αναιρεθεί.",
  "Removing...": "Αφαίρεση...",
  "Component added successfully": "Το συστατικό προστέθηκε με επιτυχία",
  "Component removed successfully": "Το συστατικό αφαιρέθηκε με επιτυχία",
  "Failed to add component. Please try again.":
    "Αποτυχία προσθήκης συστατικού. Παρακαλώ δοκιμάστε ξανά.",
  "Failed to remove component. Please try again.":
    "Αποτυχία αφαίρεσης συστατικού. Παρακαλώ δοκιμάστε ξανά.",
  "Failed to load components. Please try again.":
    "Αποτυχία φόρτωσης συστατικών. Παρακαλώ δοκιμάστε ξανά.",

  // UI Mode
  "Interface Mode": "Λειτουργία Διεπαφής",
  "Expert Mode": "Επαγγελματική Λειτουργία",
  "Web UI Settings": "Ρυθμίσεις Διεπαφής",
  "Account Settings": "Ρυθμίσεις Λογαριασμού",
  "Configure the appearance and behavior of the application":
    "Διαμορφώστε την εμφάνιση και τη συμπεριφορά της εφαρμογής",
  "Manage your account and security settings":
    "Διαχειριστείτε τις ρυθμίσεις λογαριασμού και ασφάλειας",

  // Social Sign-In
  or: "ή",
  "Continue with Google": "Συνέχεια με Google",
  "Continue with Microsoft": "Συνέχεια με Microsoft",
  "Continue with Facebook": "Συνέχεια με Facebook",
  "Sign in with Passkey": "Σύνδεση με Passkey",
  "Social sign-in failed. Please try again.":
    "Η σύνδεση μέσω κοινωνικού δικτύου απέτυχε. Παρακαλώ δοκιμάστε ξανά.",
  "Signing in...": "Σύνδεση...",

  // Linked Accounts (Account Settings)
  "Linked Accounts": "Συνδεδεμένοι Λογαριασμοί",
  "Manage social sign-in accounts linked to your profile":
    "Διαχειριστείτε τους συνδεδεμένους λογαριασμούς κοινωνικής σύνδεσης",
  "Link Account": "Σύνδεση",
  Unlink: "Αποσύνδεση",
  "Unlinking...": "Αποσύνδεση...",
  "Linking...": "Σύνδεση...",
  "Failed to link account. Please try again.":
    "Αποτυχία σύνδεσης λογαριασμού. Παρακαλώ δοκιμάστε ξανά.",
  "The social account email does not match your account email. Contact support if you need to link a different email.":
    "Το email του κοινωνικού λογαριασμού δεν ταιριάζει με το email του λογαριασμού σας. Επικοινωνήστε με την υποστήριξη αν χρειάζεται σύνδεση με διαφορετικό email.",
  "This social account is already linked to another user.":
    "Αυτός ο κοινωνικός λογαριασμός είναι ήδη συνδεδεμένος με άλλο χρήστη.",
  "Unable to link this account. Please try again.":
    "Αδυναμία σύνδεσης αυτού του λογαριασμού. Παρακαλώ δοκιμάστε ξανά.",
  "Account unlinked successfully": "Ο λογαριασμός αποσυνδέθηκε επιτυχώς",
  "Failed to unlink account": "Αποτυχία αποσύνδεσης λογαριασμού",
  "Cannot unlink your only authentication method":
    "Δεν μπορείτε να αποσυνδέσετε τη μοναδική μέθοδο αυθεντικοποίησης",
  "Link your account with social providers for easier sign-in":
    "Συνδέστε τον λογαριασμό σας με παρόχους για ευκολότερη σύνδεση",
  Google: "Google",
  Microsoft: "Microsoft",
  Facebook: "Facebook",
  "Linked on": "Συνδέθηκε στις",
  "Failed to load linked accounts":
    "Αποτυχία φόρτωσης συνδεδεμένων λογαριασμών",

  // Session Manager (Account Settings)
  "Active Sessions": "Ενεργές Συνεδρίες",
  "Manage devices and sessions signed into your account":
    "Διαχειριστείτε τις συσκευές και τις συνεδρίες που είναι συνδεδεμένες στον λογαριασμό σας",
  "Failed to load sessions": "Αποτυχία φόρτωσης συνεδριών",
  "Session revoked successfully": "Η συνεδρία ανακλήθηκε επιτυχώς",
  "Failed to revoke session": "Αποτυχία ανάκλησης συνεδρίας",
  "All other sessions have been revoked": "Όλες οι άλλες συνεδρίες ανακλήθηκαν",
  "Failed to revoke sessions": "Αποτυχία ανάκλησης συνεδριών",
  Current: "Τρέχουσα",
  "Last active": "Τελευταία δραστηριότητα",
  Revoke: "Ανάκληση",
  "Revoking...": "Ανάκληση...",
  "Revoke all other sessions": "Ανάκληση άλλων συνεδριών",
  "Revoke all other sessions?": "Ανάκληση άλλων συνεδριών;",
  "This will sign out all other devices and browsers. Only your current session will remain active.":
    "Αυτό θα αποσυνδέσει όλες τις άλλες συσκευές και προγράμματα περιήγησης. Μόνο η τρέχουσα συνεδρία σας θα παραμείνει ενεργή.",
  "Revoke all": "Ανάκληση όλων",
  "No active sessions found": "Δεν βρέθηκαν ενεργές συνεδρίες",

  '" will be permanently removed. You will no longer be able to sign in with it.':
    '" θα αφαιρεθεί οριστικά. Δεν θα μπορείτε πλέον να συνδεθείτε με αυτό.',
  "6 one-time recovery codes for emergency access":
    "6 κωδικοί μίας χρήσης για πρόσβαση έκτακτης ανάγκης",
  "Accommodation data and integrations are currently unavailable.":
    "Τα δεδομένα διαμονής και οι διασυνδέσεις δεν είναι διαθέσιμα αυτή τη στιγμή.",
  "Active Integrations": "Ενεργές Διασυνδέσεις",
  "Active Items": "Ενεργά Είδη",
  "Add Inventory Item": "Προσθήκη Είδους Αποθέματος",
  "Add Passkey": "Προσθήκη Passkey",
  "Add categories to organize your inventory items":
    "Προσθέστε κατηγορίες για να οργανώσετε τα είδη αποθέματος",
  "Add your first booking or connect integrations to start importing reservations.":
    "Προσθέστε την πρώτη κράτηση ή συνδέστε διασυνδέσεις για να ξεκινήσετε εισαγωγή κρατήσεων.",
  "Add your first customer to start tracking relationships and sales history.":
    "Προσθέστε τον πρώτο πελάτη για να ξεκινήσετε παρακολούθηση σχέσεων και ιστορικού πωλήσεων.",
  "Add your first supplier to start building procurement workflows.":
    "Προσθέστε τον πρώτο προμηθευτή για να ξεκινήσετε ροές προμηθειών.",
  Added: "Προστέθηκε",
  "Adjust Stock": "Προσαρμογή Αποθέματος",
  "Adjustment Type": "Τύπος Προσαρμογής",
  "All Categories": "Όλες οι Κατηγορίες",
  "All Status": "Όλες οι Καταστάσεις",
  "All Stock": "Όλο το Απόθεμα",
  "Allow stock to go below zero": "Να επιτρέπεται αρνητικό απόθεμα",
  "An error occurred while loading core data. Please retry.":
    "Παρουσιάστηκε σφάλμα κατά τη φόρτωση των βασικών δεδομένων. Δοκιμάστε ξανά.",
  "An error occurred while loading dashboard metrics. Please retry.":
    "Παρουσιάστηκε σφάλμα κατά τη φόρτωση των μετρήσεων του πίνακα. Δοκιμάστε ξανά.",
  "Are you sure you want to delete this category? This action cannot be undone.":
    "Είστε σίγουροι ότι θέλετε να διαγράψετε αυτή την κατηγορία; Αυτή η ενέργεια δεν αναιρείται.",
  "Are you sure you want to delete this customer?":
    "Είστε σίγουροι ότι θέλετε να διαγράψετε αυτόν τον πελάτη;",
  "Are you sure you want to delete this inventory item? This action cannot be undone.":
    "Είστε σίγουροι ότι θέλετε να διαγράψετε αυτό το είδος αποθέματος; Αυτή η ενέργεια δεν αναιρείται.",
  "Are you sure you want to delete this passkey?":
    "Είστε σίγουροι ότι θέλετε να διαγράψετε αυτό το passkey;",
  Attempt: "Προσπάθεια",
  Back: "Πίσω",
  "Batch/Lot": "Παρτίδα/Lot",
  "Batch/Lot Number": "Αριθμός Παρτίδας/Lot",
  "Booking data and platform sync keep existing behavior with clearer task framing.":
    "Τα δεδομένα κρατήσεων και ο συγχρονισμός πλατφορμών διατηρούν τη συμπεριφορά με πιο σαφή οργάνωση εργασιών.",
  "Browse official template references, then curate your own catalog for fast POS entry.":
    "Δείτε επίσημες αναφορές προτύπων και έπειτα διαμορφώστε τον δικό σας κατάλογο για γρήγορη καταχώριση POS.",
  "Build your catalog and standard pricing":
    "Δημιουργήστε τον κατάλογο και τις βασικές τιμές σας",
  CRM: "CRM",
  "Cannot delete category with items":
    "Δεν μπορεί να διαγραφεί κατηγορία με είδη",
  Catalog: "Κατάλογος",
  "Catalog and template management": "Διαχείριση καταλόγου και προτύπων",
  "Category added successfully": "Η κατηγορία προστέθηκε επιτυχώς",
  "Category deleted successfully": "Η κατηγορία διαγράφηκε επιτυχώς",
  "Category name": "Όνομα κατηγορίας",
  "Category updated successfully": "Η κατηγορία ενημερώθηκε επιτυχώς",
  "Choose a new name for this passkey.":
    "Επιλέξτε νέο όνομα για αυτό το passkey.",
  "Click 'Add Supplier' to link suppliers to this item":
    "Κάντε κλικ στο 'Προσθήκη Προμηθευτή' για σύνδεση προμηθευτών με αυτό το είδος",
  Code: "Κωδικός",
  "Collapse sidebar": "Σύμπτυξη πλαϊνής μπάρας",
  Connection: "Σύνδεση",
  Core: "Βασικά",
  "Create a purchase order once suppliers and items are ready.":
    "Δημιουργήστε παραγγελία αγοράς μόλις προμηθευτές και είδη είναι έτοιμα.",
  "Create your first inventory item to start tracking stock movements.":
    "Δημιουργήστε το πρώτο είδος αποθέματος για να ξεκινήσει η παρακολούθηση κινήσεων.",
  "Customer records are temporarily unavailable.":
    "Τα αρχεία πελατών δεν είναι προσωρινά διαθέσιμα.",
  "Delete Category": "Διαγραφή Κατηγορίας",
  "Delete Item": "Διαγραφή Είδους",
  "Delete Passkey": "Διαγραφή Passkey",
  "Delete category": "Διαγραφή κατηγορίας",
  "Delete sale": "Διαγραφή πώλησης",
  "Delete supplier": "Διαγραφή προμηθευτή",
  "Deleting...": "Διαγραφή...",
  "Description (optional)": "Περιγραφή (προαιρετικό)",
  Details: "Λεπτομέρειες",
  Disable: "Απενεργοποίηση",
  Discontinued: "Καταργημένο",
  "Discount must be zero or positive":
    "Η έκπτωση πρέπει να είναι μηδενική ή θετική",
  Edit: "Επεξεργασία",
  "Edit Inventory Item": "Επεξεργασία Είδους Αποθέματος",
  "Edit item": "Επεξεργασία είδους",
  "Edit sale": "Επεξεργασία πώλησης",
  "Edit supplier": "Επεξεργασία προμηθευτή",
  Enable: "Ενεργοποίηση",
  "Enable stock tracking for this item":
    "Ενεργοποίηση παρακολούθησης αποθέματος για αυτό το είδος",
  "Enter 6-digit code": "Εισαγάγετε 6ψήφιο κωδικό",
  "Enter a 6-digit code from your authenticator app":
    "Εισαγάγετε 6ψήφιο κωδικό από την εφαρμογή αυθεντικοποίησης",
  "Enter barcode": "Εισαγάγετε barcode",
  "Enter guest country": "Εισαγάγετε χώρα επισκέπτη",
  "Enter guest email": "Εισαγάγετε email επισκέπτη",
  "Enter guest phone": "Εισαγάγετε τηλέφωνο επισκέπτη",
  "Enter item description": "Εισαγάγετε περιγραφή είδους",
  "Enter item name": "Εισαγάγετε όνομα είδους",
  "Enter net amount": "Εισαγάγετε καθαρό ποσό",
  "Enter passkey name": "Εισαγάγετε όνομα passkey",
  "Enter the 6-digit code from your authenticator app to confirm setup":
    "Εισαγάγετε τον 6ψήφιο κωδικό από την εφαρμογή αυθεντικοποίησης για επιβεβαίωση ρύθμισης",
  "Enter your password to disable 2FA":
    "Εισαγάγετε τον κωδικό σας για απενεργοποίηση 2FA",
  "Expand sidebar": "Ανάπτυξη πλαϊνής μπάρας",
  "External change": "Εξωτερική αλλαγή",
  "Failed to add category": "Αποτυχία προσθήκης κατηγορίας",
  "Failed to add item": "Αποτυχία προσθήκης είδους",
  "Failed to add passkey": "Αποτυχία προσθήκης passkey",
  "Failed to adjust stock": "Αποτυχία προσαρμογής αποθέματος",
  "Failed to connect Gmail": "Αποτυχία σύνδεσης Gmail",
  "Failed to delete category": "Αποτυχία διαγραφής κατηγορίας",
  "Failed to delete item": "Αποτυχία διαγραφής είδους",
  "Failed to delete passkey": "Αποτυχία διαγραφής passkey",
  "Failed to load bookings. Please try again.":
    "Αποτυχία φόρτωσης κρατήσεων. Παρακαλώ δοκιμάστε ξανά.",
  "Failed to load inventory data. Please try again.":
    "Αποτυχία φόρτωσης δεδομένων αποθέματος. Παρακαλώ δοκιμάστε ξανά.",
  "Failed to load passkeys": "Αποτυχία φόρτωσης passkeys",
  "Failed to load supplier and order data. Please refresh and try again.":
    "Αποτυχία φόρτωσης δεδομένων προμηθευτών και παραγγελιών. Κάντε ανανέωση και δοκιμάστε ξανά.",
  "Failed to load suppliers. Please try again.":
    "Αποτυχία φόρτωσης προμηθευτών. Παρακαλώ δοκιμάστε ξανά.",
  "Failed to process bookings. Please try again.":
    "Αποτυχία επεξεργασίας κρατήσεων. Παρακαλώ δοκιμάστε ξανά.",
  "Failed to rename passkey": "Αποτυχία μετονομασίας passkey",
  "Failed to update category": "Αποτυχία ενημέρωσης κατηγορίας",
  "Failed to update item": "Αποτυχία ενημέρωσης είδους",
  "Failed to update profile.": "Αποτυχία ενημέρωσης προφίλ.",
  "Failed to validate catalog item.": "Αποτυχία επικύρωσης είδους καταλόγου.",
  "Failed to validate manual template details.":
    "Αποτυχία επικύρωσης στοιχείων χειροκίνητου προτύπου.",
  "Failed to verify code": "Αποτυχία επαλήθευσης κωδικού",
  "Give your passkey a name to identify it later.":
    "Δώστε όνομα στο passkey για να το αναγνωρίζετε αργότερα.",
  "Guest Country": "Χώρα Επισκέπτη",
  "Guest Email": "Email Επισκέπτη",
  "Guest Phone": "Τηλέφωνο Επισκέπτη",
  Hospitality: "Φιλοξενία",
  "How LM Korvin stores, processes and protects account and transaction data.":
    "Πώς το LM Korvin αποθηκεύει, επεξεργάζεται και προστατεύει δεδομένα λογαριασμού και συναλλαγών.",
  IBAN: "IBAN",
  "In Stock": "Σε Απόθεμα",
  Initial: "Αρχικό",
  Insights: "Στατιστικά",
  "Invalid Gmail OAuth redirect URL":
    "Μη έγκυρο URL ανακατεύθυνσης Gmail OAuth",
  "Invalid username": "Μη έγκυρο όνομα χρήστη",
  "Inventory Categories": "Κατηγορίες Αποθέματος",
  "Inventory Value": "Αξία Αποθέματος",
  "Item added successfully": "Το είδος προστέθηκε επιτυχώς",
  "Item deleted successfully": "Το είδος διαγράφηκε επιτυχώς",
  "Item name is required": "Το όνομα είδους είναι υποχρεωτικό",
  "Item updated successfully": "Το είδος ενημερώθηκε επιτυχώς",
  Items: "Είδη",
  "Last connected": "Τελευταία σύνδεση",
  "Last disconnect": "Τελευταία αποσύνδεση",
  "Last event": "Τελευταίο συμβάν",
  "Lead Time (days)": "Χρόνος Παράδοσης (ημέρες)",
  Line: "Γραμμή",
  "Link suppliers to this inventory item":
    "Συνδέστε προμηθευτές με αυτό το είδος αποθέματος",
  Live: "Ζωντανά",
  "Loading passkeys...": "Φόρτωση passkeys...",
  "Loading stock movements...": "Φόρτωση κινήσεων αποθέματος...",
  "Loading suppliers...": "Φόρτωση προμηθευτών...",
  "Low Stock": "Χαμηλό Απόθεμα",
  "Manage customer information": "Διαχείριση πληροφοριών πελατών",
  "Manage inventory items": "Διαχείριση ειδών αποθέματος",
  "Manage sales service": "Διαχείριση υπηρεσίας πωλήσεων",
  "Manage your inventory items and stock levels":
    "Διαχειριστείτε τα είδη αποθέματος και τα επίπεδα στοκ",
  "Manage your suppliers, record daily sales and track outstanding bills from a single workspace.":
    "Διαχειριστείτε προμηθευτές, καταγράψτε ημερήσιες πωλήσεις και παρακολουθήστε εκκρεμείς λογαριασμούς από ένα ενιαίο περιβάλλον.",
  "Min Order Qty": "Ελάχιστη Ποσότητα Παραγγελίας",
  "Name is required": "Το όνομα είναι υποχρεωτικό",
  Navigation: "Πλοήγηση",
  "Negative stock not allowed": "Δεν επιτρέπεται αρνητικό απόθεμα",
  "New Category": "Νέα Κατηγορία",
  "New Stock": "Νέο Απόθεμα",
  "New Stock Level": "Νέο Επίπεδο Αποθέματος",
  "New stock": "Νέο απόθεμα",
  No: "Όχι",
  "No bills have been recorded yet.":
    "Δεν έχουν καταχωρηθεί ακόμη λογαριασμοί.",
  "No bookings available": "Δεν υπάρχουν διαθέσιμες κρατήσεις",
  "No category": "Χωρίς κατηγορία",
  "No customers yet": "Δεν υπάρχουν ακόμη πελάτες",
  "No inventory items yet. Add your first item to get started.":
    "Δεν υπάρχουν ακόμη είδη αποθέματος. Προσθέστε το πρώτο είδος για να ξεκινήσετε.",
  "No items found matching your filters":
    "Δεν βρέθηκαν είδη που να ταιριάζουν στα φίλτρα σας",
  "No movements found matching your filters":
    "Δεν βρέθηκαν κινήσεις που να ταιριάζουν στα φίλτρα σας",
  "No payment method records are available for this month.":
    "Δεν υπάρχουν εγγραφές τρόπων πληρωμής για αυτόν τον μήνα.",
  "No revenue records are available for the selected timeframe.":
    "Δεν υπάρχουν εγγραφές εσόδων για το επιλεγμένο χρονικό διάστημα.",
  "No sales data exists for this seasonal window yet.":
    "Δεν υπάρχουν ακόμη δεδομένα πωλήσεων για αυτή την εποχική περίοδο.",
  "No sales or bills have been recorded yet. Add entries to unlock dashboard analytics.":
    "Δεν έχουν καταχωρηθεί ακόμη πωλήσεις ή λογαριασμοί. Προσθέστε εγγραφές για να ενεργοποιήσετε τα αναλυτικά του πίνακα.",
  "No stock movements recorded yet":
    "Δεν έχουν καταγραφεί ακόμη κινήσεις αποθέματος",
  "No suppliers available yet": "Δεν υπάρχουν ακόμη διαθέσιμοι προμηθευτές",
  "No suppliers available. Add suppliers first.":
    "Δεν υπάρχουν διαθέσιμοι προμηθευτές. Προσθέστε πρώτα προμηθευτές.",
  "Failed to load supplier links.": "Αποτυχία φόρτωσης συνδέσεων προμηθευτών.",
  "Failed to link supplier.": "Αποτυχία σύνδεσης προμηθευτή.",
  "Failed to remove supplier link.": "Αποτυχία αφαίρεσης σύνδεσης προμηθευτή.",
  "No suppliers found matching your filters":
    "Δεν βρέθηκαν προμηθευτές που να ταιριάζουν στα φίλτρα σας",
  "No suppliers found. Add your first supplier to get started.":
    "Δεν βρέθηκαν προμηθευτές. Προσθέστε τον πρώτο προμηθευτή για να ξεκινήσετε.",
  "No suppliers linked yet": "Δεν έχουν συνδεθεί ακόμη προμηθευτές",
  "No suppliers yet. Add your first supplier to get started.":
    "Δεν υπάρχουν ακόμη προμηθευτές. Προσθέστε τον πρώτο προμηθευτή για να ξεκινήσετε.",
  "Number of Guests": "Αριθμός Επισκεπτών",
  Offline: "Εκτός σύνδεσης",
  "Operational modules": "Λειτουργικές ενότητες",
  "Organize your inventory items into categories":
    "Οργανώστε τα είδη αποθέματος σε κατηγορίες",
  "Out of Stock": "Εκτός Αποθέματος",
  "Passkey Name (optional)": "Όνομα Passkey (προαιρετικό)",
  "Passkey deleted": "Το passkey διαγράφηκε",
  "Passkey registered successfully": "Το passkey καταχωρήθηκε επιτυχώς",
  "Passkey renamed": "Το passkey μετονομάστηκε",
  "Passkey sign-in failed": "Η σύνδεση με passkey απέτυχε",
  Passkeys: "Passkeys",
  "Password changed successfully. Other sessions have been revoked.":
    "Ο κωδικός άλλαξε επιτυχώς. Οι άλλες συνεδρίες ανακλήθηκαν.",
  "Phone number is required when country code is selected":
    "Ο αριθμός τηλεφώνου είναι υποχρεωτικός όταν έχει επιλεγεί κωδικός χώρας",
  "Please complete the security check":
    "Παρακαλώ ολοκληρώστε τον έλεγχο ασφαλείας",
  "Please enter a valid backup code":
    "Παρακαλώ εισαγάγετε έγκυρο εφεδρικό κωδικό",
  "Please enter a valid quantity": "Παρακαλώ εισαγάγετε έγκυρη ποσότητα",
  "Please provide valid numeric values.":
    "Παρακαλώ δώστε έγκυρες αριθμητικές τιμές.",
  "Please review booking details": "Παρακαλώ ελέγξτε τα στοιχεία κράτησης",
  "Please review item details": "Παρακαλώ ελέγξτε τα στοιχεία είδους",
  "Please review selling details": "Παρακαλώ ελέγξτε τα στοιχεία πώλησης",
  "Please review purchase order details":
    "Παρακαλώ ελέγξτε τα στοιχεία παραγγελίας αγοράς",
  "Please review receipt quantities":
    "Παρακαλώ ελέγξτε τις ποσότητες παραλαβής",
  "Please review supplier details": "Παρακαλώ ελέγξτε τα στοιχεία προμηθευτή",
  Preferred: "Προτιμώμενο",
  "Preferred Supplier": "Προτιμώμενος Προμηθευτής",
  Pricing: "Τιμολόγηση",
  "Sell this inventory item": "Πωλήστε αυτό το είδος αποθέματος",
  "Creates or updates a linked catalog item used in sales.":
    "Δημιουργεί ή ενημερώνει ένα συνδεδεμένο στοιχείο καταλόγου που χρησιμοποιείται στις πωλήσεις.",
  Sellable: "Πωλήσιμο",
  "Linked catalog item": "Συνδεδεμένο στοιχείο καταλόγου",
  "Catalog identity source": "Πηγή ταυτότητας καταλόγου",
  "Use template": "Χρήση προτύπου",
  "Manual category": "Χειροκίνητη κατηγορία",
  "Linked selling price": "Συνδεδεμένη τιμή πώλησης",
  "Set a selling price in the Pricing tab":
    "Ορίστε τιμή πώλησης στην καρτέλα Τιμολόγηση",
  "Catalog template": "Πρότυπο καταλόγου",
  "Select a template": "Επιλέξτε πρότυπο",
  "Keep this off if the item should stay inventory-only and not appear in sales.":
    "Αφήστε το κλειστό αν το είδος πρέπει να παραμείνει μόνο στο απόθεμα και να μην εμφανίζεται στις πωλήσεις.",
  "Selling price is required when the item is sellable":
    "Η τιμή πώλησης είναι υποχρεωτική όταν το είδος είναι πωλήσιμο",
  "Select a catalog template for the sellable item":
    "Επιλέξτε πρότυπο καταλόγου για το πωλήσιμο είδος",
  "Use this when the linked catalog item is produced internally.":
    "Χρησιμοποιήστε το όταν το συνδεδεμένο στοιχείο καταλόγου παράγεται εσωτερικά.",
  Procurement: "Προμηθευτές & Παραγγελίες",
  "Profile controls and multi-factor authentication are grouped into one security workspace.":
    "Οι ρυθμίσεις προφίλ και η πολυπαραγοντική αυθεντικοποίηση ομαδοποιούνται σε έναν χώρο ασφάλειας.",
  "Profiles, order history and sales contribution remain unchanged with clearer visual hierarchy.":
    "Τα προφίλ, το ιστορικό παραγγελιών και η συμβολή πωλήσεων παραμένουν ίδια, με καθαρότερη οπτική ιεράρχηση.",
  "Profit per unit": "Κέρδος ανά μονάδα",
  "Protect your account with an authenticator app and backup codes":
    "Προστατέψτε τον λογαριασμό σας με εφαρμογή αυθεντικοποίησης και εφεδρικούς κωδικούς",
  Quantity: "Ποσότητα",
  "Quantity must be greater than zero":
    "Η ποσότητα πρέπει να είναι μεγαλύτερη από μηδέν",
  Rate: "Ποσοστό",
  "Realtime updates active": "Οι ενημερώσεις σε πραγματικό χρόνο είναι ενεργές",
  "Realtime updates unavailable":
    "Οι ενημερώσεις σε πραγματικό χρόνο δεν είναι διαθέσιμες",
  Reason: "Αιτία",
  "Reason for adjustment...": "Αιτία προσαρμογής...",
  Reconnecting: "Επανασύνδεση",
  "Reconnecting to server...": "Επανασύνδεση με τον διακομιστή...",
  Reconnects: "Επανασυνδέσεις",
  "Record deleted": "Η εγγραφή διαγράφηκε",
  "Register Passkey": "Καταχώριση Passkey",
  Registering: "Καταχώριση...",
  "Remove component": "Αφαίρεση στοιχείου",
  "Remove contact": "Αφαίρεση επαφής",
  "Remove item": "Αφαίρεση είδους",
  "Remove supplier": "Αφαίρεση προμηθευτή",
  Rename: "Μετονομασία",
  "Rename Passkey": "Μετονομασία Passkey",
  Role: "Ρόλος",
  "SKU is required": "Το SKU είναι υποχρεωτικό",
  "Sale ID": "ID Πώλησης",
  "Sale total for": "Σύνολο πώλησης για",
  Save: "Αποθήκευση",
  "Search by notes or batch number...":
    "Αναζήτηση με σημειώσεις ή αριθμό παρτίδας...",
  "Search by public ID, notes or batch number...":
    "Αναζήτηση με δημόσιο ID, σημειώσεις ή αριθμό παρτίδας...",
  "Search items (name, SKU, barcode)...":
    "Αναζήτηση ειδών (όνομα, SKU, barcode)...",
  "Search items (public ID, name, SKU, barcode)...":
    "Αναζήτηση ειδών (δημόσιο ID, όνομα, SKU, barcode)...",
  "Select a catalog item": "Επιλέξτε ένα είδος καταλόγου",
  "Select category": "Επιλέξτε κατηγορία",
  Sell: "Πώληση",
  "Set To": "Ορισμός σε",
  "Set the initial stock quantity when creating a new item":
    "Ορίστε την αρχική ποσότητα αποθέματος κατά τη δημιουργία νέου είδους",
  "Sign in securely with biometrics or security keys":
    "Συνδεθείτε με ασφάλεια με βιομετρικά ή κλειδιά ασφαλείας",
  "Stock Settings": "Ρυθμίσεις Αποθέματος",
  "Stock Status": "Κατάσταση Αποθέματος",
  "Stock adjusted successfully": "Το απόθεμα προσαρμόστηκε επιτυχώς",
  "Stock visibility, movement history and replenishment actions are preserved with clearer card grouping.":
    "Η ορατότητα αποθέματος, το ιστορικό κινήσεων και οι ενέργειες αναπλήρωσης διατηρούνται με καθαρότερη ομαδοποίηση καρτών.",
  "Storage Location": "Τοποθεσία Αποθήκευσης",
  "Supplier SKU": "SKU Προμηθευτή",
  "Supplier balances will appear once bills are added.":
    "Τα υπόλοιπα προμηθευτών θα εμφανιστούν μόλις προστεθούν λογαριασμοί.",
  "Supplier's product code": "Κωδικός προϊόντος προμηθευτή",
  "Suppliers, daily sales and bills in one view":
    "Προμηθευτές, ημερήσιες πωλήσεις και λογαριασμοί σε μία προβολή",
  "Switch between high-level revenue signals and granular customer transaction history.":
    "Εναλλαγή μεταξύ συνοπτικών ενδείξεων εσόδων και αναλυτικού ιστορικού συναλλαγών πελατών.",
  "Sync completed successfully": "Ο συγχρονισμός ολοκληρώθηκε επιτυχώς",
  Synced: "Συγχρονισμένο",
  "The booking you are editing was deleted by another session.":
    "Η κράτηση που επεξεργάζεστε διαγράφηκε από άλλη συνεδρία.",
  "The catalog item you are editing was deleted by another session.":
    "Το είδος καταλόγου που επεξεργάζεστε διαγράφηκε από άλλη συνεδρία.",
  "The customer you are editing was deleted by another session.":
    "Ο πελάτης που επεξεργάζεστε διαγράφηκε από άλλη συνεδρία.",
  "The inventory module could not be initialized at this time.":
    "Η ενότητα αποθέματος δεν μπόρεσε να αρχικοποιηθεί αυτή τη στιγμή.",
  "The item you are editing was deleted by another session.":
    "Το είδος που επεξεργάζεστε διαγράφηκε από άλλη συνεδρία.",
  'The passkey "': 'Το passkey "',
  "The record you are editing was deleted by another session.":
    "Η εγγραφή που επεξεργάζεστε διαγράφηκε από άλλη συνεδρία.",
  "The sale you are editing was deleted by another session.":
    "Η πώληση που επεξεργάζεστε διαγράφηκε από άλλη συνεδρία.",
  "The supplier has been created successfully.":
    "Ο προμηθευτής δημιουργήθηκε επιτυχώς.",
  "Theme and language controls are token-driven to keep light and dark parity.":
    "Οι έλεγχοι θέματος και γλώσσας βασίζονται σε tokens για ισοτιμία μεταξύ φωτεινού και σκοτεινού θέματος.",
  "This adjustment would result in negative stock":
    "Αυτή η προσαρμογή θα οδηγούσε σε αρνητικό απόθεμα",
  "This booking was updated by another session. Close and reopen to see changes.":
    "Αυτή η κράτηση ενημερώθηκε από άλλη συνεδρία. Κλείστε και ανοίξτε ξανά για να δείτε τις αλλαγές.",
  "This catalog item was updated by another session. Close and reopen to see changes.":
    "Αυτό το είδος καταλόγου ενημερώθηκε από άλλη συνεδρία. Κλείστε και ανοίξτε ξανά για να δείτε τις αλλαγές.",
  "This customer was updated by another session. Close and reopen to see changes.":
    "Αυτός ο πελάτης ενημερώθηκε από άλλη συνεδρία. Κλείστε και ανοίξτε ξανά για να δείτε τις αλλαγές.",
  "This item was updated by another session. Close and reopen to see changes.":
    "Αυτό το είδος ενημερώθηκε από άλλη συνεδρία. Κλείστε και ανοίξτε ξανά για να δείτε τις αλλαγές.",
  "This receipt will complete the order. All ordered items will be fully received and stock levels will be updated.":
    "Αυτή η παραλαβή θα ολοκληρώσει την παραγγελία. Όλα τα παραγγελθέντα είδη θα παραληφθούν πλήρως και τα επίπεδα αποθέματος θα ενημερωθούν.",
  "This record was modified by another session. Close and reopen to see the latest data.":
    "Αυτή η εγγραφή τροποποιήθηκε από άλλη συνεδρία. Κλείστε και ανοίξτε ξανά για να δείτε τα πιο πρόσφατα δεδομένα.",
  "This record was updated by another session. Close and reopen to see changes.":
    "Αυτή η εγγραφή ενημερώθηκε από άλλη συνεδρία. Κλείστε και ανοίξτε ξανά για να δείτε τις αλλαγές.",
  "This sale was updated by another session. Close and reopen to see changes.":
    "Αυτή η πώληση ενημερώθηκε από άλλη συνεδρία. Κλείστε και ανοίξτε ξανά για να δείτε τις αλλαγές.",
  "This will cancel the purchase order. The order will be marked as cancelled but not deleted.":
    "Αυτό θα ακυρώσει την παραγγελία αγοράς. Η παραγγελία θα σημειωθεί ως ακυρωμένη αλλά δεν θα διαγραφεί.",
  "This will permanently delete the draft order. This action cannot be undone.":
    "Αυτό θα διαγράψει οριστικά την πρόχειρη παραγγελία. Αυτή η ενέργεια δεν αναιρείται.",
  "Total Items": "Σύνολο Ειδών",
  "Total Paid": "Συνολικά Πληρωμένα",
  "Total Suppliers": "Σύνολο Προμηθευτών",
  "Unable to load this page right now.":
    "Δεν είναι δυνατή η φόρτωση αυτής της σελίδας αυτή τη στιγμή.",
  "Unit price must be valid": "Η τιμή μονάδας πρέπει να είναι έγκυρη",
  Unknown: "Άγνωστο",
  "Unnamed passkey": "Passkey χωρίς όνομα",
  "Update Item": "Ενημέρωση Είδους",
  "Update inventory stock levels": "Ενημέρωση επιπέδων αποθέματος",
  "Use an app like Google Authenticator or Authy":
    "Χρησιμοποιήστε εφαρμογή όπως Google Authenticator ή Authy",
  "Use stock adjustment to modify current stock levels":
    "Χρησιμοποιήστε προσαρμογή αποθέματος για να αλλάξετε τα τρέχοντα επίπεδα",
  "Vendor master data and purchasing cycles remain unchanged, now with tighter hierarchy for dense workflows.":
    "Τα βασικά δεδομένα προμηθευτών και οι κύκλοι αγορών παραμένουν ίδια, με αυστηρότερη ιεράρχηση για πυκνές ροές εργασίας.",
  "Verify & Enable": "Επαλήθευση & Ενεργοποίηση",
  "Verify Authenticator": "Επαλήθευση Authenticator",
  "View and manage your customer profiles and purchase history.":
    "Προβάλετε και διαχειριστείτε τα προφίλ πελατών και το ιστορικό αγορών.",
  Yes: "Ναι",
  "e.g. MacBook Touch ID, YubiKey": "π.χ. MacBook Touch ID, YubiKey",
  "e.g., ITEM-001": "π.χ., ITEM-001",
  "e.g., Warehouse A, Shelf B3": "π.χ., Αποθήκη A, Ράφι B3",
  "https://example.com": "https://example.com",
  Breadcrumb: "Πλοήγηση διαδρομής",
  "Close menu": "Κλείσιμο μενού",
  Features: "Δυνατότητες",
  "Get Started": "Ξεκινήστε",
  "Go to next page": "Μετάβαση στην επόμενη σελίδα",
  "Go to previous page": "Μετάβαση στην προηγούμενη σελίδα",
  Home: "Αρχική",
  Launch: "Εκκίνηση",
  More: "Περισσότερα",
  "More pages": "Περισσότερες σελίδες",
  "Next slide": "Επόμενη διαφάνεια",
  Pagination: "Σελιδοποίηση",
  "Previous slide": "Προηγούμενη διαφάνεια",
  "Request Access": "Αίτηση πρόσβασης",
  "Start Free": "Ξεκινήστε Δωρεάν",
  "Toggle Sidebar": "Εναλλαγή πλαϊνής μπάρας",
  "View Product": "Δείτε το προϊόν",
  "View all features": "Δείτε όλες τις δυνατότητες",
  "View plans": "Δείτε τα πλάνα",
  more: "περισσότερα",
  movements: "κινήσεις",
  myDATA: "myDATA",
  reserved: "δεσμευμένο",
  suppliers: "προμηθευτές",
  Language: "Γλώσσα",
  "Select your preferred language": "Επιλέξτε την προτιμώμενη γλώσσα σας",
  "Registering...": "Καταχώριση...",
  Filters: "Φίλτρα",
  Columns: "Στήλες",
  "Copy ID": "Αντιγραφή κωδικού",
  "Copy name": "Αντιγραφή ονόματος",
  "Copy phone": "Αντιγραφή τηλεφώνου",
  "Reset columns": "Επαναφορά στηλών",
  "Clear all": "Εκκαθάριση όλων",
  Clear: "Εκκαθάριση",

  // Signup flow
  "Sign Up": "Εγγραφή",
  "Create your account": "Δημιουργήστε τον λογαριασμό σας",
  "Enter your email address": "Εισάγετε τη διεύθυνση email σας",
  "Send Verification Code": "Αποστολή Κωδικού Επαλήθευσης",
  "Sending...": "Αποστολή...",
  "Enter verification code": "Εισάγετε τον κωδικό επαλήθευσης",
  "We sent a 6-digit code to": "Στείλαμε έναν 6-ψήφιο κωδικό στο",
  "Didn't receive the code?": "Δεν λάβατε τον κωδικό;",
  "Resend Code": "Αποστολή Ξανά",
  "Resend in": "Αποστολή ξανά σε",
  "Complete Your Account": "Ολοκλήρωση Λογαριασμού",
  "Set up your profile to get started":
    "Ρυθμίστε το προφίλ σας για να ξεκινήσετε",
  "Enter a username": "Εισάγετε ένα όνομα χρήστη",
  "LM Korvin encourages secure, passwordless authentication. You can sign in anytime using an email code, passkeys, or your connected social accounts.":
    "Το LM Korvin ενθαρρύνει την ασφαλή αυθεντικοποίηση χωρίς κωδικό. Μπορείτε να συνδεθείτε οποιαδήποτε στιγμή χρησιμοποιώντας κωδικό email, passkeys ή τους συνδεδεμένους κοινωνικούς λογαριασμούς σας.",
  "I'd like to set a password": "Θέλω να ορίσω κωδικό πρόσβασης",
  "Passwords are optional. Email code sign-in is always available as a secure alternative.":
    "Οι κωδικοί πρόσβασης είναι προαιρετικοί. Η σύνδεση με κωδικό email είναι πάντα διαθέσιμη ως ασφαλής εναλλακτική.",
  "Confirm password": "Επιβεβαίωση κωδικού",
  "Passwords do not match": "Οι κωδικοί δεν ταιριάζουν",
  "Password must be at least 10 characters":
    "Ο κωδικός πρέπει να έχει τουλάχιστον 10 χαρακτήρες",
  "Secure sign-in methods": "Ασφαλείς μέθοδοι σύνδεσης",
  "Optionally connect additional sign-in methods. You can also do this later from Account Settings.":
    "Προαιρετικά συνδέστε επιπλέον μεθόδους σύνδεσης. Μπορείτε να το κάνετε και αργότερα από τις Ρυθμίσεις Λογαριασμού.",
  "Connect Google": "Σύνδεση Google",
  "Connect Microsoft": "Σύνδεση Microsoft",
  "Connect Facebook": "Σύνδεση Facebook",
  "Complete Setup": "Ολοκλήρωση Ρύθμισης",
  "Completing...": "Ολοκλήρωση...",
  "Account Created!": "Ο Λογαριασμός Δημιουργήθηκε!",
  "Your account has been created successfully.":
    "Ο λογαριασμός σας δημιουργήθηκε με επιτυχία.",
  "You can configure two-factor authentication (MFA) from Account Settings for additional security.":
    "Μπορείτε να ρυθμίσετε τον έλεγχο ταυτότητας δύο παραγόντων (MFA) από τις Ρυθμίσεις Λογαριασμού για επιπλέον ασφάλεια.",
  "You can connect additional sign-in methods (passkeys, social accounts) from Account Settings at any time.":
    "Μπορείτε να συνδέσετε επιπλέον μεθόδους σύνδεσης (passkeys, κοινωνικοί λογαριασμοί) από τις Ρυθμίσεις Λογαριασμού ανά πάσα στιγμή.",
  "Go to Dashboard": "Μετάβαση στον Πίνακα Ελέγχου",
  "Don't have an account?": "Δεν έχετε λογαριασμό;",
  "Already have an account?": "Έχετε ήδη λογαριασμό;",
  "Log in": "Σύνδεση",
  "Create Account": "Δημιουργία Λογαριασμού",
  "Creating account...": "Δημιουργία λογαριασμού...",
  "Confirm your password": "Επιβεβαιώστε τον κωδικό σας",
  "Create a password": "Δημιουργήστε κωδικό",
  "Sign up to get started with LM Korvin":
    "Εγγραφείτε για να ξεκινήσετε με το LM Korvin",
  "An account with this email already exists.":
    "Υπάρχει ήδη λογαριασμός με αυτό το email.",
  "Signup failed. Please try again.":
    "Η εγγραφή απέτυχε. Παρακαλώ δοκιμάστε ξανά.",
  "Valid email is required": "Απαιτείται έγκυρο email",
  "Email is required": "Απαιτείται email",
  "First name and last name are required": "Απαιτούνται όνομα και επώνυμο",
  "Password does not meet all requirements":
    "Ο κωδικός δεν πληροί όλες τις απαιτήσεις",
  "If an account exists for this email, a code has been sent. Please check your inbox.":
    "Εάν υπάρχει λογαριασμός με αυτό το email, ένας κωδικός έχει σταλεί. Ελέγξτε τα εισερχόμενά σας.",
  "If an account exists for this email, a reset code has been sent.":
    "Εάν υπάρχει λογαριασμός με αυτό το email, ένας κωδικός επαναφοράς έχει σταλεί.",

  // Email OTP sign-in
  "Sign in with Email Code": "Σύνδεση με Κωδικό Email",
  "Send Code": "Αποστολή Κωδικού",
  "Enter your email": "Εισάγετε το email σας",
  "e.g. user@example.com": "π.χ. user@example.com",
  "e.g. Alex": "π.χ. Αλέξης",
  "e.g. Papadopoulos": "π.χ. Παπαδόπουλος",
  "Enter the 6-digit code sent to your email":
    "Εισάγετε τον 6-ψήφιο κωδικό που στάλθηκε στο email σας",
  "Back to password login": "Επιστροφή στη σύνδεση με κωδικό",
  "Code sent! Check your email.": "Ο κωδικός στάλθηκε! Ελέγξτε το email σας.",
  "Verifying code...": "Επαλήθευση κωδικού...",
  "Invalid or expired code": "Μη έγκυρος ή ληγμένος κωδικός",

  // Password reset via OTP
  "Forgot password?": "Ξεχάσατε τον κωδικό;",
  "Reset Password": "Επαναφορά Κωδικού",
  "Reset your password": "Επαναφορά κωδικού πρόσβασης",
  "Enter your email to receive a reset code":
    "Εισάγετε το email σας για να λάβετε κωδικό επαναφοράς",
  "Enter the 6-digit code to reset your password":
    "Εισάγετε τον 6-ψήφιο κωδικό για επαναφορά κωδικού",
  "Set your new password": "Ορίστε τον νέο σας κωδικό",
  "Send Reset Code": "Αποστολή Κωδικού Επαναφοράς",
  "Reset code sent! Check your email.":
    "Ο κωδικός επαναφοράς στάλθηκε! Ελέγξτε το email σας.",
  "Resetting password...": "Επαναφορά κωδικού...",
  "Password does not meet requirements": "Ο κωδικός δεν πληροί τις απαιτήσεις",
  "Password reset successful!": "Επιτυχής επαναφορά κωδικού!",
  "You can now log in with your new password.":
    "Μπορείτε τώρα να συνδεθείτε με τον νέο σας κωδικό.",
  "Failed to reset password": "Αποτυχία επαναφοράς κωδικού",
  "Failed to send reset code": "Αποτυχία αποστολής κωδικού επαναφοράς",
  "Back to login": "Επιστροφή στη σύνδεση",

  // Auth hardening — signup cooldown/abort
  "Too many signup attempts. Please try again in {min} minutes.":
    "Πολλές απόπειρες εγγραφής. Παρακαλώ δοκιμάστε ξανά σε {min} λεπτά.",
  "Signup flow expired. Please start again.":
    "Η διαδικασία εγγραφής έληξε. Παρακαλώ ξεκινήστε ξανά.",

  // Auth hardening — password reset cooldown/expire
  "Too many reset attempts. Please try again in {min} minutes.":
    "Πολλές απόπειρες επαναφοράς. Παρακαλώ δοκιμάστε ξανά σε {min} λεπτά.",
  "Password reset expired. Please start again.":
    "Η επαναφορά κωδικού έληξε. Παρακαλώ ξεκινήστε ξανά.",

  // Auth hardening — social login for non-onboarded users
  "This social account is not linked to an active LM Korvin account. Please sign up first or log in with your credentials.":
    "Αυτός ο λογαριασμός κοινωνικής σύνδεσης δεν είναι συνδεδεμένος με ενεργό λογαριασμό LM Korvin. Παρακαλώ εγγραφείτε πρώτα ή συνδεθείτε με τα στοιχεία σας.",

  // ── Organization & Onboarding ──────────────────────────────────────
  Organization: "Οργανισμός",
  "Organization Settings": "Ρυθμίσεις Οργανισμού",
  "Organization Name": "Όνομα Οργανισμού",
  "Organization Data Management": "Διαχείριση Δεδομένων Οργανισμού",
  "Create Organization": "Δημιουργία Οργανισμού",
  "Creating organization...": "Δημιουργία οργανισμού...",
  "Organization created successfully": "Ο οργανισμός δημιουργήθηκε επιτυχώς",
  "Complete your organization setup to start using LM Korvin.":
    "Ολοκληρώστε τη ρύθμιση του οργανισμού σας για να ξεκινήσετε.",
  "Set up your organization": "Ρυθμίστε τον οργανισμό σας",
  "GEMI Lookup": "Αναζήτηση ΑΦΜ",
  "Manual Entry": "Χειροκίνητη Εισαγωγή",
  "GEMI Number": "Αριθμός ΓΕΜΗ",
  "Enter GEMI number": "Εισάγετε αριθμό ΓΕΜΗ",
  "Enter AFM": "Εισάγετε ΑΦΜ",
  "Look up company": "Αναζήτηση εταιρείας",
  "Looking up...": "Αναζήτηση...",
  "Company data loaded successfully":
    "Τα στοιχεία της εταιρείας φορτώθηκαν επιτυχώς",
  "Business not found": "Η επιχείρηση δεν βρέθηκε",
  "Lookup failed. You can enter the data manually.":
    "Η αναζήτηση απέτυχε. Μπορείτε να εισάγετε τα στοιχεία χειροκίνητα.",
  "Enter manually": "Χειροκίνητη εισαγωγή",
  "Tax ID (AFM)": "ΑΦΜ",
  Profession: "Επάγγελμα",
  Street: "Οδός",
  "Street Number": "Αριθμός",
  Region: "Περιφέρεια",
  General: "Γενικά",
  "Business Details": "Στοιχεία Επιχείρησης",
  "Update organization details": "Ενημέρωση στοιχείων οργανισμού",
  "Organization details updated": "Τα στοιχεία ενημερώθηκαν",
  "Failed to update organization details": "Αποτυχία ενημέρωσης στοιχείων",

  // ── Members & Roles ────────────────────────────────────────────────
  Members: "Μέλη",
  "Manage members": "Διαχείριση μελών",
  "Invite Member": "Πρόσκληση Μέλους",
  "Invite a new member": "Πρόσκληση νέου μέλους",
  "Email address": "Διεύθυνση email",
  "Select role": "Επιλέξτε ρόλο",
  "Send Invitation": "Αποστολή Πρόσκλησης",
  "Invitation sent": "Η πρόσκληση στάλθηκε",
  "Invitation sent successfully": "Η πρόσκληση στάλθηκε επιτυχώς",
  "Failed to send invitation": "Αποτυχία αποστολής πρόσκλησης",
  "Remove Member": "Αφαίρεση Μέλους",
  "Are you sure you want to remove this member?":
    "Είστε σίγουροι ότι θέλετε να αφαιρέσετε αυτό το μέλος;",
  "This will permanently remove the user from the orginization. This action cannot be undone.":
    "Αυτό θα αφαιρέσει οριστικά τον χρήστη από τον οργανισμό. Αυτή η ενέργεια δεν μπορεί να αναιρεθεί.",
  "Member removed": "Το μέλος αφαιρέθηκε",
  "Failed to remove member": "Αποτυχία αφαίρεσης μέλους",
  "Change Role": "Αλλαγή Ρόλου",
  "Confirm role change": "Επιβεβαίωση αλλαγής ρόλου",
  "Role updated": "Ο ρόλος ενημερώθηκε",
  "Failed to update role": "Αποτυχία ενημέρωσης ρόλου",
  "Review the role details below before saving this change.":
    "Ελέγξτε τα στοιχεία του ρόλου παρακάτω πριν αποθηκεύσετε αυτή την αλλαγή.",
  "Cannot remove the organization owner":
    "Δεν μπορείτε να αφαιρέσετε τον ιδιοκτήτη",
  "Only one owner per organization is allowed":
    "Επιτρέπεται μόνο ένας ιδιοκτήτης ανά οργανισμό",
  "Current role": "Τρέχων ρόλος",
  "New role": "Νέος ρόλος",
  "What this role allows": "Τι επιτρέπει αυτός ο ρόλος",
  Owner: "Ιδιοκτήτης",
  Admin: "Διαχειριστής",
  Editor: "Συντάκτης",
  Viewer: "Αναγνώστης",
  owner: "Ιδιοκτήτης",
  admin: "Διαχειριστής",
  editor: "Συντάκτης",
  viewer: "Αναγνώστης",
  "Full access to organization management and team access.":
    "Πλήρης πρόσβαση στη διαχείριση οργανισμού και στην πρόσβαση της ομάδας.",
  "Invite members and change roles": "Πρόσκληση μελών και αλλαγή ρόλων",
  "Update organization settings and shared configuration":
    "Ενημέρωση ρυθμίσεων οργανισμού και κοινής παραμετροποίησης",
  "Can manage daily work without access to team administration.":
    "Μπορεί να διαχειρίζεται την καθημερινή εργασία χωρίς πρόσβαση στη διαχείριση της ομάδας.",
  "Create and update operational records":
    "Δημιουργία και ενημέρωση λειτουργικών εγγραφών",
  "Work with catalog, customers, and sales":
    "Εργασία με κατάλογο, πελάτες και πωλήσεις",
  "Read-only access for teammates who only need visibility.":
    "Πρόσβαση μόνο για ανάγνωση για μέλη που χρειάζονται μόνο ορατότητα.",
  "Review data, history, and shared records":
    "Προβολή δεδομένων, ιστορικού και κοινών εγγραφών",
  "Cannot edit records or manage members":
    "Δεν μπορεί να επεξεργάζεται εγγραφές ή να διαχειρίζεται μέλη",

  // ── Notifications ──────────────────────────────────────────────────
  Notifications: "Ειδοποιήσεις",
  "No notifications": "Χωρίς ειδοποιήσεις",
  "You have no pending notifications.": "Δεν υπάρχουν εκκρεμείς ειδοποιήσεις.",
  "Organization Invitation": "Πρόσκληση Οργανισμού",
  "invited you to join": "σας προσκάλεσε στον",
  as: "ως",
  Accept: "Αποδοχή",
  Reject: "Απόρριψη",
  "Accepting...": "Αποδοχή...",
  "Rejecting...": "Απόρριψη...",
  "Invitation accepted": "Η πρόσκληση έγινε αποδεκτή",
  "Invitation rejected": "Η πρόσκληση απορρίφθηκε",
  "Failed to accept invitation": "Αποτυχία αποδοχής πρόσκλησης",
  "Failed to reject invitation": "Αποτυχία απόρριψης πρόσκλησης",

  // ── Sidebar User Popup ─────────────────────────────────────────────
  Billing: "Χρεώσεις",
  "Coming soon": "Σύντομα",
  "Log out": "Αποσύνδεση",

  // ── Organization Settings Tabs ─────────────────────────────────────
  "Cash Register": "Ταμειακή Μηχανή",
  "Billing management will be available in a future update.":
    "Η διαχείριση χρεώσεων θα είναι διαθέσιμη σε επόμενη έκδοση.",
  "Base Register Amount": "Βασικό Ποσό Ταμείου",

  // ── Plan Limits ────────────────────────────────────────────────────
  "Organization limit reached": "Συμπληρώθηκε το όριο οργανισμών",
  "You have reached the maximum number of organizations for your plan.":
    "Φτάσατε τον μέγιστο αριθμό οργανισμών για το πλάνο σας.",

  // ── Missing Organization / Onboarding Strings ─────────────────────
  "Organization Setup": "Ρύθμιση Οργανισμού",
  "Set up your business to start using LM Korvin":
    "Ρυθμίστε την επιχείρησή σας για να ξεκινήσετε με το LM Korvin",
  "Enter your GEMI number to auto-fill your business details":
    "Εισαγάγετε τον ΑΦΜ για αυτόματη συμπλήρωση των στοιχείων",
  "Business data loaded successfully. Review and submit below.":
    "Τα στοιχεία επιχείρησης φορτώθηκαν. Ελέγξτε και υποβάλετε παρακάτω.",
  "GEMI number is required": "Ο ΑΦΜ είναι υποχρεωτικός",
  "GEMI lookup failed. Please try again or enter data manually.":
    "Η αναζήτηση στο μητρώο επιχειρήσεων απέτυχε. Δοκιμάστε ξανά ή εισαγάγετε τα στοιχεία χειροκίνητα.",
  "Business registry lookup timed out. Please try again or enter details manually.":
    "Η αναζήτηση στο μητρώο επιχειρήσεων έληξε χρονικά. Δοκιμάστε ξανά ή εισαγάγετε τα στοιχεία χειροκίνητα.",
  "Enter your GEMI code to auto-fill, or fill in the details manually below":
    "Εισαγάγετε τον ΑΦΜ για αυτόματη συμπλήρωση ή συμπληρώστε τα στοιχεία χειροκίνητα",
  "Auto-filled from GEMI registry":
    "Αυτόματη συμπλήρωση από το μητρώο επιχειρήσεων",
  "Enter competent GEMI service": "Εισαγάγετε αρμόδια υπηρεσία ΓΕΜΗ",
  "Registered from GEMI data": "Καταχωρήθηκε από δεδομένα ΓΕΜΗ",
  "These details were pre-filled from GEMI — you can edit them anytime.":
    "Τα στοιχεία συμπληρώθηκαν από τη ΓΕΜΗ — μπορείτε να τα επεξεργαστείτε οποτεδήποτε.",
  "This organization was registered from GEMI data and business details must be updated from the registry source.":
    "Αυτός ο οργανισμός καταχωρήθηκε από δεδομένα ΓΕΜΗ και τα στοιχεία επιχείρησης πρέπει να ενημερώνονται από την πηγή του μητρώου.",
  "Use the same business setup flow as first-time onboarding, including optional GEMI lookup.":
    "Χρησιμοποιήστε την ίδια ροή ρύθμισης επιχείρησης όπως στην πρώτη είσοδο, με προαιρετική αναζήτηση μέσω ΑΦΜ.",
  "Network error. Please try again.": "Σφάλμα δικτύου. Δοκιμάστε ξανά.",
  "Company name is required": "Η επωνυμία εταιρείας είναι υποχρεωτική",
  "Failed to create organization": "Αποτυχία δημιουργίας οργανισμού",
  "Searching...": "Αναζήτηση...",
  "Enter business profession": "Εισαγάγετε επάγγελμα",
  "Enter street": "Εισαγάγετε οδό",
  "Enter number": "Εισαγάγετε αριθμό",
  "Enter region": "Εισαγάγετε περιφέρεια",
  "Team Members": "Μέλη Ομάδας",
  "No organization": "Χωρίς οργανισμό",
  "No pending notifications": "Δεν υπάρχουν εκκρεμείς ειδοποιήσεις",
  from: "από",
  "Manage your organization": "Διαχείριση οργανισμού",
  "Business details, team members, data management and billing.":
    "Στοιχεία επιχείρησης, μέλη ομάδας, διαχείριση δεδομένων και χρεώσεις.",
  "Organization updated successfully": "Ο οργανισμός ενημερώθηκε επιτυχώς",
  "Failed to update organization": "Αποτυχία ενημέρωσης οργανισμού",
  "Send an invitation to join this organization":
    "Αποστολή πρόσκλησης για συμμετοχή στον οργανισμό",
  "Your organization's legal and contact information":
    "Νομικά στοιχεία και πληροφορίες επικοινωνίας του οργανισμού",
  "Manage who has access to this organization":
    "Διαχειριστείτε ποιος έχει πρόσβαση σε αυτόν τον οργανισμό",
  "Cash register updated": "Η ταμειακή ενημερώθηκε",
  Number: "Αριθμός",
  "Billing and subscription management will be available in a future update.":
    "Η διαχείριση χρεώσεων και συνδρομών θα είναι διαθέσιμη σε μελλοντική ενημέρωση.",
  "Sync conflict": "Σφάλμα συγχρονισμού",
  "This record changed elsewhere. Your unsaved changes were kept for review.":
    "Αυτή η εγγραφή άλλαξε αλλού. Οι μη αποθηκευμένες αλλαγές σας διατηρήθηκαν για έλεγχο.",
  "This record was deleted elsewhere. Your unsaved changes were kept for review.":
    "Αυτή η εγγραφή διαγράφηκε αλλού. Οι μη αποθηκευμένες αλλαγές σας διατηρήθηκαν για έλεγχο.",
  "Current server version": "Τρέχουσα έκδοση διακομιστή",
  "Reload current values": "Επαναφόρτωση τρεχουσών τιμών",
  "Reapply my changes": "Επανεφαρμογή των αλλαγών μου",
  "A change could not be saved. Please try again.":
    "Μια αλλαγή δεν αποθηκεύτηκε. Παρακαλώ δοκιμάστε ξανά.",
  "Some changes could not be saved. Please try again.":
    "Κάποιες αλλαγές δεν αποθηκεύτηκαν. Παρακαλώ δοκιμάστε ξανά.",
  // ── Vehicles operation ─────────────────────────────────────────────
  Vehicles: "Οχήματα",
  "Manage vehicles, repair orders, appointments, sales listings and rentals":
    "Διαχείριση οχημάτων, εντολών επισκευής, ραντεβού, αγγελιών πώλησης και ενοικιάσεων",
  "Schedule service appointments and configure appointment sale prompts":
    "Προγραμματισμός ραντεβού σέρβις και ρύθμιση προτεινόμενων πωλήσεων",
  "Service appointments and sale prompts":
    "Ραντεβού σέρβις και προτεινόμενες πωλήσεις",
  "Staff scheduling and online booking":
    "Προγραμματισμός προσωπικού και online κρατήσεις",
  "Manage staff availability, services, appointments and public booking":
    "Διαχειριστείτε τη διαθεσιμότητα προσωπικού, τις υπηρεσίες, τα ραντεβού και τις δημόσιες κρατήσεις",
  "Create your organization first to schedule staff and accept bookings.":
    "Δημιουργήστε πρώτα τον οργανισμό σας για να προγραμματίζετε προσωπικό και να δέχεστε κρατήσεις.",
  "Choose a service before saving the appointment.":
    "Επιλέξτε υπηρεσία πριν αποθηκεύσετε το ραντεβού.",
  "Choose a staff member before saving the appointment.":
    "Επιλέξτε εργαζόμενο πριν αποθηκεύσετε το ραντεβού.",
  "Pick a customer or enter details below":
    "Επιλέξτε πελάτη ή συμπληρώστε τα στοιχεία παρακάτω",
  "Anonymous client": "Ανώνυμος πελάτης",
  "No contact details or confirmation email":
    "Χωρίς στοιχεία επικοινωνίας ή email επιβεβαίωσης",
  "Send confirmation email to the client":
    "Αποστολή email επιβεβαίωσης στον πελάτη",
  "Confirmation email is unavailable for anonymous appointments.":
    "Το email επιβεβαίωσης δεν είναι διαθέσιμο για ανώνυμα ραντεβού.",
  "This customer has no email address.":
    "Αυτός ο πελάτης δεν έχει διεύθυνση email.",
  "The appointment was saved and the confirmation email was sent.":
    "Το ραντεβού αποθηκεύτηκε και το email επιβεβαίωσης στάλθηκε.",
  "The appointment was saved, but outbound email is not configured.":
    "Το ραντεβού αποθηκεύτηκε, αλλά η αποστολή email δεν έχει ρυθμιστεί.",
  "The appointment was saved, but the confirmation email could not be sent.":
    "Το ραντεβού αποθηκεύτηκε, αλλά δεν ήταν δυνατή η αποστολή του email επιβεβαίωσης.",
  "Appointment saved": "Το ραντεβού αποθηκεύτηκε",
  "Customer name": "Όνομα πελάτη",
  "Add internal notes for the appointment":
    "Προσθέστε εσωτερικές σημειώσεις για το ραντεβού",
  "Select all": "Επιλογή όλων",
  "Select row": "Επιλογή γραμμής",
  "Day view": "Προβολή ημέρας",
  "Week view": "Προβολή εβδομάδας",
  "List view": "Προβολή λίστας",
  "Lock appointment movement": "Κλείδωμα μετακίνησης ραντεβού",
  "Allow appointment movement": "Ενεργοποίηση μετακίνησης ραντεβού",
  Closure: "Διακοπή",
  Unavailable: "Μη διαθέσιμο",
  "All locations": "Όλες οι τοποθεσίες",
  "Schedule interaction mode": "Λειτουργία προγράμματος",
  "Locked mode": "Κλειδωμένο",
  "Appointment mode": "Επεξεργασία ραντεβού",
  "Closure mode": "Δημιουργία διακοπής",
  "Schedule views": "Προβολές προγράμματος",
  "Closure moved": "Η διακοπή μετακινήθηκε",
  "Add closure": "Προσθήκη διακοπής",
  "Edit closure": "Επεξεργασία διακοπής",
  "Delete closure?": "Διαγραφή διακοπής;",
  "Closure deleted": "Η διακοπή διαγράφηκε",
  "Couldn't delete closure": "Δεν ήταν δυνατή η διαγραφή της διακοπής",
  "Choose a staff member before saving the closure.":
    "Επιλέξτε εργαζόμενο πριν αποθηκεύσετε τη διακοπή.",
  "Pick a start and end time for the closure.":
    "Επιλέξτε ώρα έναρξης και λήξης για τη διακοπή.",
  "Optional closure notes": "Προαιρετικές σημειώσεις διακοπής",
  "The closure was updated.": "Η διακοπή ενημερώθηκε.",
  "The closure was added to the schedule.":
    "Η διακοπή προστέθηκε στο πρόγραμμα.",
  "The closure was removed from the schedule.":
    "Η διακοπή αφαιρέθηκε από το πρόγραμμα.",
  "No staff selected": "Δεν έχει επιλεγεί προσωπικό",
  "Select at least one staff member to view the schedule.":
    "Επιλέξτε τουλάχιστον έναν εργαζόμενο για να δείτε το πρόγραμμα.",
  "Not working": "Δεν εργάζεται",
  "Search appointments": "Αναζήτηση ραντεβού",
  "Delete Appointment": "Διαγραφή ραντεβού",
  "Appointment moved": "Το ραντεβού μετακινήθηκε",
  "New appointment": "Νέο ραντεβού",
  "This staff member cannot perform the appointment topic.":
    "Αυτό το μέλος προσωπικού δεν μπορεί να αναλάβει το θέμα του ραντεβού.",
  "The staff member is not working during that time.":
    "Το μέλος προσωπικού δεν εργάζεται εκείνη την ώρα.",
  "Appointments cannot be moved into the past.":
    "Τα ραντεβού δεν μπορούν να μετακινηθούν στο παρελθόν.",
  "That time overlaps another appointment or closure.":
    "Αυτή η ώρα επικαλύπτεται με άλλο ραντεβού ή διακοπή.",
  "Choose one of the highlighted booking start times.":
    "Επιλέξτε μία από τις επισημασμένες ώρες έναρξης κράτησης.",
  "Appointment updated": "Το ραντεβού ενημερώθηκε",
  "Appointment deleted": "Το ραντεβού διαγράφηκε",
  "Couldn't update appointment": "Δεν ήταν δυνατή η ενημέρωση του ραντεβού",
  "Couldn't delete appointment": "Δεν ήταν δυνατή η διαγραφή του ραντεβού",
  "The appointment status was updated.":
    "Η κατάσταση του ραντεβού ενημερώθηκε.",
  "The appointment was added to the schedule.":
    "Το ραντεβού προστέθηκε στο πρόγραμμα.",
  "The appointment was removed from the schedule.":
    "Το ραντεβού αφαιρέθηκε από το πρόγραμμα.",
  "The appointment was updated.": "Το ραντεβού ενημερώθηκε.",
  "The schedule was updated with the new time and staff member.":
    "Το πρόγραμμα ενημερώθηκε με τη νέα ώρα και τον εργαζόμενο.",
  "duration in minutes": "διάρκεια σε λεπτά",
  "Room / resource": "Χώρος / πόρος",
  "Optional room or resource": "Προαιρετικός χώρος ή πόρος",
  "Optional bay or lift": "Προαιρετική θέση ή ανυψωτήρας",
  "Vehicle (optional)": "Όχημα (προαιρετικά)",
  "Link a vehicle if relevant": "Συνδέστε όχημα, αν είναι σχετικό",
  "Service shop, garage, dealership and rentals — in one operation":
    "Συνεργείο, αντιπροσωπεία και ενοικιάσεις — σε μία λειτουργία",
  "Repair Orders": "Εντολές Επισκευής",
  "Service Appointments": "Ραντεβού Σέρβις",
  "Sales Listings": "Αγγελίες Πώλησης",
  "Rental Fleet": "Στόλος Ενοικιάσεων",
  Invoicing: "Τιμολόγηση",
  "Generated invoice documents": "Παραστατικά τιμολόγησης",
  "Preview and download generated invoice documents":
    "Προεπισκόπηση και λήψη παραστατικών τιμολόγησης",
  "Preview, download and remove generated invoice snapshots.":
    "Προεπισκόπηση, λήψη και αφαίρεση αποθηκευμένων παραστατικών.",
  "Create your organization first to generate invoices.":
    "Δημιουργήστε πρώτα τον οργανισμό σας για να εκδίδετε παραστατικά.",
  "Generated invoices": "Παραστατικά",
  "Total invoiced": "Σύνολο τιμολογημένο",
  "Invoiced sources": "Τιμολογημένες πηγές",
  "Greek invoices": "Ελληνικά παραστατικά",
  "Invoice documents": "Παραστατικά τιμολόγησης",
  "All the invoices": "Όλα τα παραστατικά",
  "Saved invoice snapshots ready for preview, download or removal.":
    "Αποθηκευμένα παραστατικά έτοιμα για προεπισκόπηση, λήψη ή αφαίρεση.",
  "Search invoices": "Αναζήτηση παραστατικών",
  invoices: "παραστατικά",
  Invoice: "Παραστατικό",
  "Invoice preview": "Προεπισκόπηση παραστατικού",
  Source: "Πηγή",
  "Document kind": "Τύπος παραστατικού",
  "Sales invoice": "Τιμολόγιο πώλησης",
  "Retail receipt": "Απόδειξη λιανικής",
  "Service invoice": "Τιμολόγιο υπηρεσιών",
  "Vehicle sales invoice": "Τιμολόγιο πώλησης οχήματος",
  "Rental invoice": "Τιμολόγιο ενοικίασης",
  "Customer sale": "Πώληση πελάτη",
  "Repair order": "Εντολή επισκευής",
  "Vehicle sale": "Πώληση οχήματος",
  "Vehicle rental": "Ενοικίαση οχήματος",
  "Loading invoices...": "Φόρτωση παραστατικών...",
  "No invoices yet": "Δεν υπάρχουν παραστατικά ακόμα",
  "Send a sale, repair order, vehicle sale or rental for invoicing to generate the first invoice.":
    "Στείλτε πώληση, εντολή επισκευής, πώληση οχήματος ή ενοικίαση για τιμολόγηση για να δημιουργηθεί το πρώτο παραστατικό.",
  "Select an invoice to preview": "Επιλέξτε παραστατικό για προεπισκόπηση",
  "Preview invoice": "Προεπισκόπηση παραστατικού",
  "Download invoice": "Λήψη παραστατικού",
  "Remove invoice": "Αφαίρεση παραστατικού",
  "Couldn't download invoice": "Δεν ήταν δυνατή η λήψη του παραστατικού",
  "Failed to download invoice.": "Αποτυχία λήψης παραστατικού.",
  "Invoice removed": "Το παραστατικό αφαιρέθηκε",
  "Issue delivery note": "Έκδοση δελτίου αποστολής",
  "Delivery note issued": "Το δελτίο αποστολής εκδόθηκε",
  "Couldn't issue the delivery note":
    "Δεν ήταν δυνατή η έκδοση του δελτίου αποστολής",
  "A numbered transport document issued before the goods move.":
    "Αριθμημένο παραστατικό διακίνησης που εκδίδεται πριν τη μετακίνηση των αγαθών.",
  "Vehicle plate": "Πινακίδα οχήματος",
  "e.g. ΑΒΧ-1234": "π.χ. ΑΒΧ-1234",
  "Movement purpose": "Σκοπός διακίνησης",
  "Dispatch date": "Ημερομηνία αποστολής",
  "Loading address": "Τόπος φόρτωσης",
  "Unloading address": "Τόπος παράδοσης",
  "Defaults to the organization address":
    "Προεπιλογή: η διεύθυνση του οργανισμού",
  "Defaults to the customer address": "Προεπιλογή: η διεύθυνση του πελάτη",
  Storage: "Φύλαξη",
  "Internal transfer": "Ενδοδιακίνηση",
  Issued: "Εκδόθηκε",
  "In transit": "Σε διακίνηση",
  Delivered: "Παραδόθηκε",
  "Advance delivery status": "Επόμενη κατάσταση παράδοσης",
  "Delivery status updated": "Η κατάσταση παράδοσης ενημερώθηκε",
  "Couldn't update the delivery status":
    "Δεν ήταν δυνατή η ενημέρωση της κατάστασης παράδοσης",
  "Delivery note": "Δελτίο αποστολής",
  Quotes: "Προσφορές",
  Quote: "Προσφορά",
  "New quote": "Νέα προσφορά",
  "Edit quote": "Επεξεργασία προσφοράς",
  "Quote created": "Η προσφορά δημιουργήθηκε",
  "Quote updated": "Η προσφορά ενημερώθηκε",
  "Couldn't save the quote": "Δεν ήταν δυνατή η αποθήκευση της προσφοράς",
  "Create quote": "Δημιουργία προσφοράς",
  "Sales offers": "Προσφορές πώλησης",
  "Prepare price offers for customers and convert accepted ones into sales.":
    "Ετοιμάστε προσφορές τιμών για πελάτες και μετατρέψτε τις αποδεκτές σε πωλήσεις.",
  "Prepare price offers and convert them into sales":
    "Ετοιμάστε προσφορές τιμών και μετατρέψτε τις σε πωλήσεις",
  "Create your organization first to prepare quotes.":
    "Δημιουργήστε πρώτα τον οργανισμό σας για να ετοιμάσετε προσφορές.",
  "A sales offer you can convert into a sale once accepted.":
    "Μια προσφορά πώλησης που μπορείτε να μετατρέψετε σε πώληση μόλις γίνει αποδεκτή.",
  "No catalog entries yet. Create them under Products & Services before preparing a quote.":
    "Δεν υπάρχουν είδη καταλόγου ακόμα. Δημιουργήστε τα στα Προϊόντα & Υπηρεσίες πριν ετοιμάσετε προσφορά.",
  Buy: "Αγορά",
  "No quotes yet": "Δεν υπάρχουν προσφορές ακόμα",
  "Create your first quote to send a customer a price offer.":
    "Δημιουργήστε την πρώτη σας προσφορά για να στείλετε σε πελάτη προσφορά τιμής.",
  "Search by number or customer...": "Αναζήτηση με αριθμό ή πελάτη...",
  "Search by number, customer or product...":
    "Αναζήτηση με αριθμό, πελάτη ή προϊόν...",
  "Valid until": "Ισχύει έως",
  "No customer": "Χωρίς πελάτη",
  "Open value": "Αξία ανοιχτών",
  Sent: "Απεσταλμένη",
  Accepted: "Αποδεκτή",
  Declined: "Απορρίφθηκε",
  Open: "Ανοιχτές",
  "Unit price": "Τιμή μονάδας",
  "Mark as sent": "Σήμανση ως απεσταλμένη",
  "Mark as declined": "Σήμανση ως απορριφθείσα",
  "Quote marked as sent": "Η προσφορά σημάνθηκε ως απεσταλμένη",
  "Quote marked as declined": "Η προσφορά σημάνθηκε ως απορριφθείσα",
  "Accept & convert to sale": "Αποδοχή & μετατροπή σε πώληση",
  "Quote accepted": "Η προσφορά έγινε αποδεκτή",
  "Sale created": "Δημιουργήθηκε πώληση",
  "Couldn't accept the quote": "Δεν ήταν δυνατή η αποδοχή της προσφοράς",
  "Edit quote ": "Επεξεργασία προσφοράς",
  "Delete quote": "Διαγραφή προσφοράς",
  "Delete quote?": "Διαγραφή προσφοράς;",
  "Quote deleted": "Η προσφορά διαγράφηκε",
  "Couldn't delete the quote": "Δεν ήταν δυνατή η διαγραφή της προσφοράς",
  "This permanently removes the quote and its lines.":
    "Αυτό διαγράφει οριστικά την προσφορά και τις γραμμές της.",
  "Add line": "Προσθήκη γραμμής",
  "Remove line": "Αφαίρεση γραμμής",
  "Prepare price offers for customers and convert accepted ones into sales":
    "Ετοιμάστε προσφορές τιμών για πελάτες",
  "Prepare quotes": "Ετοιμάστε προσφορές",
  "Scheduled emails & alerts": "Προγραμματισμένα email & ειδοποιήσεις",
  "Email saved reports on a cadence, or get low-stock and receivables digests.":
    "Στείλτε αποθηκευμένες αναφορές με email σε τακτά διαστήματα, ή λάβετε συνόψεις χαμηλού αποθέματος και απαιτήσεων.",
  "New schedule": "Νέος προγραμματισμός",
  "Edit schedule": "Επεξεργασία προγραμματισμού",
  "Delete schedule": "Διαγραφή προγραμματισμού",
  "Update schedule": "Ενημέρωση προγραμματισμού",
  "Create schedule": "Δημιουργία προγραμματισμού",
  "No schedules yet": "Δεν υπάρχουν προγραμματισμοί ακόμα",
  "Schedule saved": "Ο προγραμματισμός αποθηκεύτηκε",
  "Schedule deleted": "Ο προγραμματισμός διαγράφηκε",
  "Couldn't save the schedule":
    "Δεν ήταν δυνατή η αποθήκευση του προγραμματισμού",
  "Couldn't delete the schedule":
    "Δεν ήταν δυνατή η διαγραφή του προγραμματισμού",
  "It will be emailed on its cadence.":
    "Θα αποστέλλεται με email στο πρόγραμμά του.",
  "Saved report": "Αποθηκευμένη αναφορά",
  "Low stock alert": "Ειδοποίηση χαμηλού αποθέματος",
  "Receivables alert": "Ειδοποίηση απαιτήσεων",
  "Select a saved report": "Επιλέξτε αποθηκευμένη αναφορά",
  "Day of week": "Ημέρα εβδομάδας",
  "Day of month": "Ημέρα μήνα",
  "Send at": "Ώρα αποστολής",
  Recipients: "Παραλήπτες",
  "Separate multiple addresses with commas.":
    "Διαχωρίστε πολλαπλές διευθύνσεις με κόμματα.",
  Enabled: "Ενεργό",
  "Send now": "Αποστολή τώρα",
  "Email sent": "Το email στάλθηκε",
  "Email not configured": "Το email δεν έχει ρυθμιστεί",
  "Nothing to report": "Δεν υπάρχει κάτι προς αναφορά",
  Failed: "Απέτυχε",
  "The digest had no rows, so no email was sent.":
    "Η σύνοψη δεν είχε γραμμές, οπότε δεν στάλθηκε email.",
  "Outbound email is not configured on the server.":
    "Η εξερχόμενη αλληλογραφία δεν έχει ρυθμιστεί στον διακομιστή.",
  "Price lists": "Τιμοκατάλογοι",
  "Price list": "Τιμοκατάλογος",
  "New price list": "Νέος τιμοκατάλογος",
  "Edit price list": "Επεξεργασία τιμοκαταλόγου",
  "Delete price list": "Διαγραφή τιμοκαταλόγου",
  "Update price list": "Ενημέρωση τιμοκαταλόγου",
  "Create price list": "Δημιουργία τιμοκαταλόγου",
  "Price list saved": "Ο τιμοκατάλογος αποθηκεύτηκε",
  "Price list deleted": "Ο τιμοκατάλογος διαγράφηκε",
  "Couldn't save the price list":
    "Δεν ήταν δυνατή η αποθήκευση του τιμοκαταλόγου",
  "Couldn't delete the price list":
    "Δεν ήταν δυνατή η διαγραφή του τιμοκαταλόγου",
  "Customer-specific prices: per-item quantity tiers plus a % adjustment for everything else.":
    "Τιμές ανά πελάτη: κλιμακωτές τιμές ανά είδος συν % προσαρμογή για όλα τα υπόλοιπα.",
  "No price lists yet. Create one and assign it to customers.":
    "Δεν υπάρχουν τιμοκατάλογοι ακόμα. Δημιουργήστε έναν και αναθέστε τον σε πελάτες.",
  "Default prices": "Προεπιλεγμένες τιμές",
  "Adjustment %": "Προσαρμογή %",
  "Applied to items without a tier below. −10 means 10% discount.":
    "Εφαρμόζεται σε είδη χωρίς κλίμακα παρακάτω. Το −10 σημαίνει έκπτωση 10%.",
  "Item price tiers": "Κλιμακωτές τιμές ειδών",
  "From quantity": "Από ποσότητα",
  "Qty ≥": "Ποσ. ≥",
  "Add tier": "Προσθήκη κλίμακας",
  "No adjustment": "Χωρίς προσαρμογή",
  tiers: "κλίμακες",
  "e.g. Wholesale": "π.χ. Χονδρική",
  "Credit limit": "Πιστωτικό όριο",
  "No limit": "Χωρίς όριο",
  "Credit limit warning": "Προειδοποίηση πιστωτικού ορίου",
  "outstanding of": "ανεξόφλητα από όριο",
  "limit — this sale exceeds it.": "— αυτή η πώληση το υπερβαίνει.",
  "Unit serial number": "Σειριακός αριθμός μονάδας",
  "Optional — checks the serial register":
    "Προαιρετικό — ελέγχει το μητρώο σειριακών",
  "Warranty work": "Εργασία εγγύησης",
  "Serial not found in the register": "Ο σειριακός δεν βρέθηκε στο μητρώο",
  "Copy share link": "Αντιγραφή συνδέσμου κοινοποίησης",
  "Share link copied": "Ο σύνδεσμος αντιγράφηκε",
  "The customer can accept or decline online.":
    "Ο πελάτης μπορεί να αποδεχτεί ή να απορρίψει online.",
  "The customer can view and download the PDF.":
    "Ο πελάτης μπορεί να δει και να κατεβάσει το PDF.",
  "Couldn't create the share link":
    "Δεν ήταν δυνατή η δημιουργία του συνδέσμου",
  Offer: "Προσφορά",
  "Awaiting your response": "Αναμένουμε την απάντησή σας",
  "You accepted this offer. Thank you!":
    "Αποδεχτήκατε την προσφορά. Ευχαριστούμε!",
  "You declined this offer.": "Απορρίψατε την προσφορά.",
  For: "Για",
  "Accept offer": "Αποδοχή προσφοράς",
  Decline: "Απόρριψη",
  "Loading…": "Φόρτωση…",
  "Preparing PDF…": "Προετοιμασία PDF…",
  "Download PDF": "Λήψη PDF",
  "Unit tracking": "Παρακολούθηση μονάδων",
  "Serial numbers": "Σειριακοί αριθμοί",
  "Lots / batches (expiry)": "Παρτίδες (λήξη)",
  "Changeable only while stock is 0. Movements then require serial/lot detail.":
    "Αλλάζει μόνο όταν το απόθεμα είναι 0. Οι κινήσεις μετά απαιτούν σειριακούς/παρτίδες.",
  "Warranty (months)": "Εγγύηση (μήνες)",
  "No warranty": "Χωρίς εγγύηση",
  "One serial per line, matching the quantity":
    "Ένας σειριακός ανά γραμμή, όσοι και η ποσότητα",
  "Lot allocations": "Κατανομές παρτίδων",
  "Lot number": "Αριθμός παρτίδας",
  "Expiry date": "Ημερομηνία λήξης",
  "Add lot": "Προσθήκη παρτίδας",
  "One per line: lot number x quantity":
    "Μία ανά γραμμή: αριθμός παρτίδας x ποσότητα",
  "Serial register": "Μητρώο σειριακών",
  "Lot register": "Μητρώο παρτίδων",
  "Look up any serial number (warranty check)":
    "Αναζητήστε οποιονδήποτε σειριακό (έλεγχος εγγύησης)",
  "Look up": "Αναζήτηση",
  "No serial found with that number.":
    "Δεν βρέθηκε σειριακός με αυτόν τον αριθμό.",
  "No serials yet — receive stock with serial numbers to register units.":
    "Δεν υπάρχουν σειριακοί ακόμα — παραλάβετε απόθεμα με σειριακούς αριθμούς.",
  "No lots yet — receive stock with lot allocations to register batches.":
    "Δεν υπάρχουν παρτίδες ακόμα — παραλάβετε απόθεμα με κατανομές παρτίδων.",
  Out: "Εξήλθε",
  "Warranty until": "Εγγύηση έως",
  "Warranty expired": "Η εγγύηση έληξε",
  "Warranty active until": "Εγγύηση ενεργή έως",
  "Warranty expired on": "Η εγγύηση έληξε στις",
  Expires: "Λήγει",
  "No expiry": "Χωρίς λήξη",
  "In stock": "Σε απόθεμα",
  Consumed: "Αναλώθηκε",
  Removed: "Αφαιρέθηκε",
  "Expiring lots alert": "Ειδοποίηση παρτίδων προς λήξη",
  "Cycle count reminder": "Υπενθύμιση κυκλικής απογραφής",
  "Track sales leads through the pipeline":
    "Παρακολουθήστε ευκαιρίες πώλησης στη διοχέτευση",
  "Leads, follow-ups and an activity log — from first contact to customer.":
    "Ευκαιρίες, follow-ups και ημερολόγιο ενεργειών — από την πρώτη επαφή μέχρι τον πελάτη.",
  "Create your organization first to track sales leads.":
    "Δημιουργήστε πρώτα τον οργανισμό σας για να παρακολουθείτε ευκαιρίες.",
  "Open leads": "Ανοιχτές ευκαιρίες",
  "Pipeline value": "Αξία διοχέτευσης",
  Won: "Κερδισμένη",
  Lost: "Χαμένη",
  Contacted: "Σε επαφή",
  "Follow-ups due": "Εκκρεμή follow-ups",
  "Sales pipeline": "Διοχέτευση πωλήσεων",
  "Drag leads between stages to update the pipeline.":
    "Σύρετε τις ευκαιρίες μεταξύ σταδίων για να ενημερώσετε τη διοχέτευση.",
  "Search leads": "Αναζήτηση ευκαιριών",
  "Showing {{shown}} of {{total}} leads":
    "Εμφάνιση {{shown}} από {{total}} ευκαιρίες",
  "Showing {{shown}} of {{total}} actions":
    "Εμφάνιση {{shown}} από {{total}} ενέργειες",
  "Showing {{shown}} of {{total}} events":
    "Εμφάνιση {{shown}} από {{total}} συμβάντα",
  "Showing {{shown}} of {{total}} quotes":
    "Εμφάνιση {{shown}} από {{total}} προσφορές",
  "Due now": "Εκκρεμεί τώρα",
  Upcoming: "Προσεχή",
  "Not scheduled": "Χωρίς προγραμματισμό",
  "No leads match your search": "Δεν βρέθηκαν ευκαιρίες που να ταιριάζουν",
  "Try changing your search or filters.":
    "Δοκιμάστε να αλλάξετε την αναζήτηση ή τα φίλτρα.",
  "Drop lead here": "Αφήστε την ευκαιρία εδώ",
  "No leads in this stage": "Δεν υπάρχουν ευκαιρίες σε αυτό το στάδιο",
  "No contact assigned": "Δεν έχει οριστεί επαφή",
  "Open activity": "Άνοιγμα δραστηριότητας",
  Activity: "Δραστηριότητα",
  "New activity": "Νέα δραστηριότητα",
  "Log activity": "Καταγραφή δραστηριότητας",
  "Date & time": "Ημερομηνία & ώρα",
  Now: "Τώρα",
  Lead: "Ευκαιρία",
  "No value estimate": "Χωρίς εκτίμηση αξίας",
  "Customer linked": "Συνδεδεμένος πελάτης",
  "No leads yet": "Δεν υπάρχουν ευκαιρίες ακόμα",
  "Capture your first sales opportunity and move it through the pipeline.":
    "Καταγράψτε την πρώτη σας ευκαιρία πώλησης και προχωρήστε τη στη διοχέτευση.",
  "New lead": "Νέα ευκαιρία",
  "Edit lead": "Επεξεργασία ευκαιρίας",
  "Update lead": "Ενημέρωση ευκαιρίας",
  "Create lead": "Δημιουργία ευκαιρίας",
  "Lead created": "Η ευκαιρία δημιουργήθηκε",
  "Lead updated": "Η ευκαιρία ενημερώθηκε",
  "Lead deleted": "Η ευκαιρία διαγράφηκε",
  "The opportunity was added to the sales pipeline.":
    "Η ευκαιρία προστέθηκε στη διοχέτευση πωλήσεων.",
  "Your changes to the opportunity were saved.":
    "Οι αλλαγές στην ευκαιρία αποθηκεύτηκαν.",
  "The opportunity was removed from the sales pipeline.":
    "Η ευκαιρία αφαιρέθηκε από τη διοχέτευση πωλήσεων.",
  "Lead won!": "Η ευκαιρία κερδήθηκε!",
  "Couldn't save the lead": "Δεν ήταν δυνατή η αποθήκευση της ευκαιρίας",
  "Couldn't update the lead": "Δεν ήταν δυνατή η ενημέρωση της ευκαιρίας",
  "Couldn't delete the lead": "Δεν ήταν δυνατή η διαγραφή της ευκαιρίας",
  "Couldn't log the activity": "Δεν ήταν δυνατή η καταγραφή της ενέργειας",
  "Delete lead": "Διαγραφή ευκαιρίας",
  "This lead will be permanently deleted. This action cannot be undone.":
    "Αυτή η ευκαιρία θα διαγραφεί οριστικά. Αυτή η ενέργεια δεν μπορεί να αναιρεθεί.",
  "This lead was deleted by another session. Close the editor and use the latest pipeline.":
    "Αυτή η ευκαιρία διαγράφηκε από άλλη συνεδρία. Κλείστε την επεξεργασία και χρησιμοποιήστε την ενημερωμένη διοχέτευση.",
  "This lead was changed by another session. Reload the CRM page and try again.":
    "Αυτή η ευκαιρία άλλαξε από άλλη συνεδρία. Επαναφορτώστε τη σελίδα CRM και δοκιμάστε ξανά.",
  "Your active organization changed. Return to the CRM page and try again.":
    "Ο ενεργός οργανισμός σας άλλαξε. Επιστρέψτε στη σελίδα CRM και δοκιμάστε ξανά.",
  "The request was cancelled because your session or organization changed. Try again.":
    "Το αίτημα ακυρώθηκε επειδή άλλαξε η συνεδρία ή ο οργανισμός σας. Δοκιμάστε ξανά.",
  "You are offline. Reconnect before changing CRM leads.":
    "Είστε εκτός σύνδεσης. Συνδεθείτε ξανά πριν αλλάξετε ευκαιρίες στο CRM.",
  "Your session expired. Sign in again before changing CRM leads.":
    "Η συνεδρία σας έληξε. Συνδεθείτε ξανά πριν αλλάξετε ευκαιρίες στο CRM.",
  "You do not have permission to change CRM leads.":
    "Δεν έχετε δικαίωμα να αλλάξετε ευκαιρίες στο CRM.",
  "CRM is receiving too many requests. Wait a moment and try again.":
    "Το CRM δέχεται πάρα πολλά αιτήματα. Περιμένετε λίγο και δοκιμάστε ξανά.",
  "We couldn't save this lead. Review the details and try again.":
    "Δεν ήταν δυνατή η αποθήκευση αυτής της ευκαιρίας. Ελέγξτε τα στοιχεία και δοκιμάστε ξανά.",
  "We couldn't update this lead. Reload the pipeline and try again.":
    "Δεν ήταν δυνατή η ενημέρωση αυτής της ευκαιρίας. Επαναφορτώστε τη διοχέτευση και δοκιμάστε ξανά.",
  "We couldn't delete this lead. Reload the pipeline and try again.":
    "Δεν ήταν δυνατή η διαγραφή αυτής της ευκαιρίας. Επαναφορτώστε τη διοχέτευση και δοκιμάστε ξανά.",
  "We couldn't log this activity. Reload the lead and try again.":
    "Δεν ήταν δυνατή η καταγραφή αυτής της δραστηριότητας. Επαναφορτώστε την ευκαιρία και δοκιμάστε ξανά.",
  "A lead title is required": "Ο τίτλος της ευκαιρίας είναι υποχρεωτικός",
  "The value estimate must be zero or a positive amount":
    "Η εκτιμώμενη αξία πρέπει να είναι μηδέν ή θετικό ποσό",
  "The selected customer is invalid": "Ο επιλεγμένος πελάτης δεν είναι έγκυρος",
  "The selected customer was not found": "Ο επιλεγμένος πελάτης δεν βρέθηκε",
  "Unknown pipeline stage": "Άγνωστο στάδιο διοχέτευσης",
  "Activity kind must be note, call, email or meeting":
    "Ο τύπος δραστηριότητας πρέπει να είναι σημείωση, κλήση, email ή συνάντηση",
  "The activity needs a description": "Η δραστηριότητα χρειάζεται περιγραφή",
  "A lead is required": "Απαιτείται ευκαιρία",
  "The linked customer no longer exists":
    "Ο συνδεδεμένος πελάτης δεν υπάρχει πλέον",
  "Advance stage": "Επόμενο στάδιο",
  "Mark won (convert to customer)": "Κερδισμένη (μετατροπή σε πελάτη)",
  "Mark lost": "Σήμανση ως χαμένη",
  "Follow up": "Follow-up",
  "A sales opportunity you move through the pipeline.":
    "Μια ευκαιρία πώλησης που προχωράτε στη διοχέτευση.",
  "Customer / client": "Πελάτης / επαφή",
  "Select an existing customer": "Επιλέξτε υπάρχοντα πελάτη",
  "No linked customer": "Χωρίς συνδεδεμένο πελάτη",
  "e.g. Fleet service contract": "π.χ. Σύμβαση συντήρησης στόλου",
  "Enter contact name": "Εισαγάγετε όνομα επαφής",
  "Select lead source": "Επιλέξτε πηγή ευκαιρίας",
  "Pick a follow-up date": "Επιλέξτε ημερομηνία follow-up",
  "Add context, requirements or next steps":
    "Προσθέστε πληροφορίες, απαιτήσεις ή επόμενα βήματα",
  "Add a short activity note": "Προσθέστε μια σύντομη σημείωση δραστηριότητας",
  Title: "Τίτλος",
  "Value estimate": "Εκτίμηση αξίας",
  "Next follow-up": "Επόμενο follow-up",
  Referral: "Σύσταση",
  "Walk-in": "Επίσκεψη",
  Note: "Σημείωση",
  Call: "Κλήση",
  Meeting: "Συνάντηση",
  "Stage change": "Αλλαγή σταδίου",
  "What happened?": "Τι έγινε;",
  Log: "Καταγραφή",
  "No activity yet.": "Δεν υπάρχει δραστηριότητα ακόμα.",
  "Activity log": "Ημερολόγιο ενεργειών",
  "Follow-ups reminder": "Υπενθύμιση follow-ups",
  "Book an appointment": "Κλείστε ραντεβού",
  "Your appointment is booked!": "Το ραντεβού σας κλείστηκε!",
  "We'll contact you if anything changes.":
    "Θα επικοινωνήσουμε μαζί σας αν αλλάξει κάτι.",
  "Pick a date & time": "Επιλέξτε ημερομηνία & ώρα",
  "Your details": "Τα στοιχεία σας",
  "Make & model": "Μάρκα & μοντέλο",
  "What do you need?": "Τι χρειάζεστε;",
  "Booking…": "Κράτηση…",
  "Confirm booking": "Επιβεβαίωση κράτησης",
  "Online booking": "Online ραντεβού",
  "Public booking page": "Δημόσια σελίδα κρατήσεων",
  "Publish a customer-facing page that writes confirmed bookings directly to the staff schedule.":
    "Δημοσιεύστε μια σελίδα για πελάτες που καταχωρεί τις επιβεβαιωμένες κρατήσεις απευθείας στο πρόγραμμα του προσωπικού.",
  "Turn the booking page on when services, staff and working hours are ready.":
    "Ενεργοποιήστε τη σελίδα όταν οι υπηρεσίες, το προσωπικό και τα ωράρια είναι έτοιμα.",
  "Public link": "Δημόσιος σύνδεσμος",
  "Share this stable link with customers or add it to your website.":
    "Μοιραστείτε αυτόν τον σταθερό σύνδεσμο με πελάτες ή προσθέστε τον στον ιστότοπό σας.",
  "Preview page": "Προεπισκόπηση σελίδας",
  "Staff-owned availability": "Διαθεσιμότητα ανά εργαζόμενο",
  "Every staff member has their own weekly hours, breaks, date overrides and services. The public page only offers slots from that personal schedule.":
    "Κάθε εργαζόμενος έχει δικό του εβδομαδιαίο ωράριο, διαλείμματα, εξαιρέσεις ημερομηνιών και υπηρεσίες. Η δημόσια σελίδα προτείνει ώρες μόνο από αυτό το προσωπικό πρόγραμμα.",
  "Manage staff schedules": "Διαχείριση ωραρίων προσωπικού",
  "Booking policies": "Πολιτικές κρατήσεων",
  "Control when appointments can start and how customers can manage them.":
    "Ελέγξτε πότε μπορούν να ξεκινούν τα ραντεβού και πώς τα διαχειρίζονται οι πελάτες.",
  "Booking window": "Χρονικό πλαίσιο κρατήσεων",
  "Set the minimum notice, change deadline and how far ahead customers can book.":
    "Ορίστε την ελάχιστη προειδοποίηση, την προθεσμία αλλαγής και πόσο νωρίτερα μπορούν να κλείνουν οι πελάτες.",
  "Appointment start times": "Ώρες έναρξης ραντεβού",
  "Define how available start times are generated inside each staff member's working hours.":
    "Ορίστε πώς δημιουργούνται οι διαθέσιμες ώρες έναρξης μέσα στο ωράριο κάθε εργαζομένου.",
  "Start-time grid": "Πλέγμα ωρών έναρξης",
  "Choose the interval and whether the grid follows the clock or starts with the staff member's shift.":
    "Επιλέξτε το βήμα και αν το πλέγμα ακολουθεί το ρολόι ή ξεκινά με τη βάρδια του εργαζομένου.",
  "Staff shift start": "Έναρξη βάρδιας εργαζομένου",
  "Spacing between appointments": "Κενό μεταξύ ραντεβού",
  "Keep preparation time around bookings and decide whether appointments may start immediately after one another.":
    "Κρατήστε χρόνο προετοιμασίας γύρω από τις κρατήσεις και ορίστε αν τα ραντεβού μπορούν να ξεκινούν αμέσως το ένα μετά το άλλο.",
  "Service duration": "Διάρκεια υπηρεσίας",
  "Use each service's exact duration or round it up to the next slot interval.":
    "Χρησιμοποιήστε την ακριβή διάρκεια κάθε υπηρεσίας ή στρογγυλοποιήστε την στο επόμενο βήμα ώρας.",
  Standard: "Κανονική",
  "Choose the customer booking flow that best fits your service list.":
    "Επιλέξτε τη ροή κράτησης που ταιριάζει καλύτερα στη λίστα υπηρεσιών σας.",
  "Step-by-step flow with a booking summary.":
    "Ροή βήμα προς βήμα με σύνοψη κράτησης.",
  "A denser flow that keeps the booking on one screen.":
    "Πιο πυκνή ροή που κρατά την κράτηση σε μία οθόνη.",
  "Block organization-wide holidays or override availability for a specific date.":
    "Αποκλείστε αργίες για όλη την επιχείρηση ή αλλάξτε τη διαθεσιμότητα για συγκεκριμένη ημερομηνία.",
  "Save booking settings": "Αποθήκευση ρυθμίσεων κρατήσεων",
  "A public page where customers book a free slot straight into your appointments.":
    "Μια δημόσια σελίδα όπου οι πελάτες κλείνουν ελεύθερη ώρα απευθείας στα ραντεβού σας.",
  "Copy link": "Αντιγραφή συνδέσμου",
  "Slot length (min)": "Διάρκεια ραντεβού (λεπτά)",
  "Parallel capacity": "Παράλληλη χωρητικότητα",
  "Minimum notice (hours)": "Ελάχιστη προειδοποίηση (ώρες)",
  "Booking horizon (days)": "Ορίζοντας κρατήσεων (ημέρες)",
  "Bookings land at": "Οι κρατήσεις καταχωρούνται στην τοποθεσία",
  "Opening hours": "Ώρες λειτουργίας",
  "Public booking": "Δημόσιες κρατήσεις",
  "Scheduling settings": "Ρυθμίσεις προγραμματισμού",
  "Change notice (hours)": "Περιθώριο αλλαγής (ώρες)",
  "Back-to-back bookings": "Διαδοχικά ραντεβού",
  Avoid: "Αποφυγή",
  Allow: "Επιτρέπονται",
  "Only back-to-back": "Μόνο διαδοχικά",
  "Buffer between bookings (min)": "Κενό μεταξύ ραντεβού (λεπτά)",
  "Duration on the slot grid": "Διάρκεια στο πλέγμα ωρών",
  "Exact duration": "Ακριβής διάρκεια",
  "Round up to slot": "Στρογγυλοποίηση στην επόμενη ώρα",
  "Slot grid anchor": "Έναρξη πλέγματος ωρών",
  Clock: "Ρολόι",
  "Opening time": "Ώρα έναρξης",
  "Customer self-management": "Αυτοδιαχείριση από τον πελάτη",
  "Customers can reschedule or cancel from their private link.":
    "Οι πελάτες μπορούν να αλλάξουν ή να ακυρώσουν από τον ιδιωτικό σύνδεσμό τους.",
  "Public page layout": "Διάταξη δημόσιας σελίδας",
  "Standard with summary": "Κανονική με σύνοψη",
  Compact: "Συμπαγής",
  "Bookable services": "Υπηρεσίες διαθέσιμες για κράτηση",
  "Services come from Products & Services. Set their appointment duration and public visibility here.":
    "Οι υπηρεσίες προέρχονται από τα Προϊόντα & Υπηρεσίες. Ορίστε εδώ τη διάρκεια και τη δημόσια διαθεσιμότητά τους.",
  "Add an active service in Products & Services first.":
    "Προσθέστε πρώτα μια ενεργή υπηρεσία στα Προϊόντα & Υπηρεσίες.",
  "Bookable online": "Διαθέσιμη online",
  "Save bookable services": "Αποθήκευση υπηρεσιών κράτησης",
  "Bookable services saved": "Οι υπηρεσίες κράτησης αποθηκεύτηκαν",
  "Durations and public booking visibility were updated.":
    "Οι διάρκειες και η δημόσια προβολή ενημερώθηκαν.",
  "Couldn't save services": "Δεν ήταν δυνατή η αποθήκευση των υπηρεσιών",
  "Appointment availability": "Διαθεσιμότητα ραντεβού",
  "Staff schedule": "Ωράριο προσωπικού",
  "Set the recurring hours, breaks, services and personal exceptions for each staff member.":
    "Ορίστε το επαναλαμβανόμενο ωράριο, τα διαλείμματα, τις υπηρεσίες και τις προσωπικές εξαιρέσεις κάθε εργαζομένου.",
  "Add an active staff member to configure appointment availability.":
    "Προσθέστε έναν ενεργό εργαζόμενο για να ρυθμίσετε τη διαθεσιμότητα ραντεβού.",
  Mon: "Δευ",
  Tue: "Τρί",
  Wed: "Τετ",
  Thu: "Πέμ",
  Fri: "Παρ",
  Sat: "Σάβ",
  Sun: "Κυρ",
  "Set each staff member's recurring hours, break, calendar color, and services.":
    "Ορίστε τις επαναλαμβανόμενες ώρες, το διάλειμμα, το χρώμα ημερολογίου και τις υπηρεσίες κάθε εργαζομένου.",
  "Staff appointment availability": "Διαθεσιμότητα ραντεβού εργαζομένου",
  "Recurring working hours": "Επαναλαμβανόμενο ωράριο",
  "Break start": "Έναρξη διαλείμματος",
  "Break end": "Λήξη διαλείμματος",
  "Calendar color": "Χρώμα ημερολογίου",
  "Services this staff member can perform": "Υπηρεσίες που μπορεί να εκτελέσει",
  "Leave every service unchecked to allow all appointment services.":
    "Αφήστε όλες τις υπηρεσίες μη επιλεγμένες για να επιτρέπονται όλες.",
  "Save availability": "Αποθήκευση διαθεσιμότητας",
  "Save staff schedule": "Αποθήκευση ωραρίου προσωπικού",
  "Availability saved": "Η διαθεσιμότητα αποθηκεύτηκε",
  "The staff calendar and public booking availability were updated.":
    "Το ημερολόγιο εργαζομένου και η δημόσια διαθεσιμότητα ενημερώθηκαν.",
  "Couldn't save availability": "Δεν ήταν δυνατή η αποθήκευση διαθεσιμότητας",
  "Edit availability": "Επεξεργασία διαθεσιμότητας",
  "working days": "εργάσιμες ημέρες",
  "All appointment services": "Όλες οι υπηρεσίες ραντεβού",
  "Staff member": "Εργαζόμενος",
  "Pick a staff member": "Επιλέξτε εργαζόμενο",
  "No services found": "Δεν βρέθηκαν υπηρεσίες",
  "Technician name": "Όνομα τεχνικού",
  minutes: "λεπτά",
  Day: "Ημέρα",
  Week: "Εβδομάδα",
  List: "Λίστα",
  "All staff": "Όλο το προσωπικό",
  Unassigned: "Χωρίς ανάθεση",
  "Couldn't move appointment": "Δεν ήταν δυνατή η μετακίνηση του ραντεβού",
  "Choose location": "Επιλέξτε τοποθεσία",
  "Choose service": "Επιλέξτε υπηρεσία",
  "Choose staff member": "Επιλέξτε εργαζόμενο",
  "Choose date and time": "Επιλέξτε ημερομηνία και ώρα",
  "Choose a date to see available times.":
    "Επιλέξτε ημερομηνία για να δείτε διαθέσιμες ώρες.",
  "Choose a service to begin.": "Επιλέξτε υπηρεσία για να ξεκινήσετε.",
  "Your appointment": "Το ραντεβού σας",
  "Full name": "Ονοματεπώνυμο",
  "Vehicle plate (optional)": "Πινακίδα οχήματος (προαιρετικά)",
  "Anything the team should know before your appointment?":
    "Υπάρχει κάτι που πρέπει να γνωρίζει η ομάδα πριν το ραντεβού;",
  "Online booking is not configured yet.":
    "Οι online κρατήσεις δεν έχουν ρυθμιστεί ακόμη.",
  "Change language": "Αλλαγή γλώσσας",
  "Change theme": "Αλλαγή θέματος",
  "Manage booking": "Διαχείριση κράτησης",
  "Booking not found": "Η κράτηση δεν βρέθηκε",
  "Current appointment": "Τρέχον ραντεβού",
  "Changes are allowed up to": "Οι αλλαγές επιτρέπονται έως",
  "before the appointment.": "πριν από το ραντεβού.",
  Reschedule: "Αλλαγή ώρας",
  "Confirm new time": "Επιβεβαίωση νέας ώρας",
  "Cancel booking": "Ακύρωση κράτησης",
  "This booking has been cancelled.": "Αυτή η κράτηση έχει ακυρωθεί.",
  "Closures and special hours": "Κλειστές ημέρες και ειδικό ωράριο",
  "Block holidays or override opening hours for a specific date.":
    "Αποκλείστε αργίες ή αλλάξτε το ωράριο για συγκεκριμένη ημερομηνία.",
  "Special hours": "Ειδικό ωράριο",
  "Repeat every year": "Επανάληψη κάθε χρόνο",
  "Closed yearly": "Κλειστά κάθε χρόνο",
  "Remove closure": "Αφαίρεση κλειστής ημέρας",
  "Remove special hours": "Αφαίρεση ειδικού ωραρίου",
  "Special staff schedule": "Ειδικό ωράριο εργαζομένου",
  "Override this person's regular hours or mark a personal day off.":
    "Αλλάξτε το κανονικό ωράριο ή ορίστε προσωπικό ρεπό.",
  Working: "Εργάζεται",
  "Day off": "Ρεπό",
  "Remove special schedule": "Αφαίρεση ειδικού ωραρίου",
  "Booking progress": "Πρόοδος κράτησης",
  "All dates": "Όλες οι ημερομηνίες",
  "Next 7 days": "Επόμενες 7 ημέρες",
  "Next 30 days": "Επόμενες 30 ημέρες",
  "Public booking rules and availability were updated.":
    "Οι κανόνες και η διαθεσιμότητα δημόσιων κρατήσεων ενημερώθηκαν.",
  "The public booking link is ready to share.":
    "Ο σύνδεσμος δημόσιων κρατήσεων είναι έτοιμος για κοινοποίηση.",
  "Worked hours": "Ώρες εργασίας",
  "Shifts per person — exported to your accountant with the monthly package.":
    "Βάρδιες ανά άτομο — εξάγονται στον λογιστή σας με το μηνιαίο πακέτο.",
  "Previous week": "Προηγούμενη εβδομάδα",
  "Next week": "Επόμενη εβδομάδα",
  "Add shift": "Προσθήκη βάρδιας",
  "Edit shift": "Επεξεργασία βάρδιας",
  "Update shift": "Ενημέρωση βάρδιας",
  "Delete shift": "Διαγραφή βάρδιας",
  "No shifts this week.": "Δεν υπάρχουν βάρδιες αυτή την εβδομάδα.",
  "Week total": "Σύνολο εβδομάδας",
  "Shift saved": "Η βάρδια αποθηκεύτηκε",
  "Shift deleted": "Η βάρδια διαγράφηκε",
  "Couldn't save the shift": "Δεν ήταν δυνατή η αποθήκευση της βάρδιας",
  "Couldn't delete the shift": "Δεν ήταν δυνατή η διαγραφή της βάρδιας",
  "Worked hours are computed from start/end minus the break.":
    "Οι ώρες υπολογίζονται από έναρξη/λήξη μείον το διάλειμμα.",
  Person: "Άτομο",
  "Select person": "Επιλέξτε άτομο",
  Start: "Έναρξη",
  End: "Λήξη",
  "Break (min)": "Διάλειμμα (λεπτά)",
  "Needs approval": "Απαιτεί έγκριση",
  "Approve order": "Έγκριση παραγγελίας",
  "Order approved": "Η παραγγελία εγκρίθηκε",
  "Couldn't approve the order": "Δεν ήταν δυνατή η έγκριση της παραγγελίας",
  "Procurement approvals": "Εγκρίσεις προμηθειών",
  "Purchase orders at or over this amount need an owner/admin approval before they can advance or receive stock. Leave empty to disable.":
    "Παραγγελίες αγοράς ίσες ή πάνω από αυτό το ποσό χρειάζονται έγκριση ιδιοκτήτη/διαχειριστή πριν προχωρήσουν ή παραλάβουν απόθεμα. Αφήστε κενό για απενεργοποίηση.",
  "Approval threshold": "Όριο έγκρισης",
  Off: "Ανενεργό",
  "PO approvals are off.": "Οι εγκρίσεις παραγγελιών είναι ανενεργές.",
  "Orders at or over the threshold now require approval.":
    "Οι παραγγελίες στο ή πάνω από το όριο απαιτούν πλέον έγκριση.",
  "Serials (comma-separated)": "Σειριακοί (με κόμματα)",
  "Lots: number x qty, comma-separated": "Παρτίδες: αριθμός x ποσ., με κόμματα",
  "Accountant export": "Εξαγωγή για λογιστή",
  "Sales journal, expenses journal and VAT summary as CSV — download or email them to your accountant.":
    "Ημερολόγιο πωλήσεων, ημερολόγιο εξόδων και σύνοψη ΦΠΑ σε CSV — κατεβάστε τα ή στείλτε τα στον λογιστή σας.",
  From: "Από",
  To: "Έως",
  "Accountant email (optional)": "Email λογιστή (προαιρετικό)",
  "Email to accountant": "Αποστολή στον λογιστή",
  "Download CSVs": "Λήψη CSV",
  "Export ready": "Η εξαγωγή είναι έτοιμη",
  documents: "παραστατικά",
  "Couldn't build the export": "Δεν ήταν δυνατή η δημιουργία της εξαγωγής",
  "Couldn't send the export": "Δεν ήταν δυνατή η αποστολή της εξαγωγής",
  Document: "Παραστατικό",
  Net: "Καθαρή αξία",
  "Net total": "Σύνολο καθαρής αξίας",
  "VAT total": "Σύνολο ΦΠΑ",
  "Gross total": "Συνολική αξία",
  Reference: "Αναφορά",
  "Payment status": "Κατάσταση πληρωμής",
  Section: "Ενότητα",
  "Sales (output)": "Πωλήσεις (εκροές)",
  "Sales total": "Σύνολο πωλήσεων",
  "Purchases (input)": "Αγορές (εισροές)",
  "VAT balance": "Υπόλοιπο ΦΠΑ",
  Receivables: "Απαιτήσεις",
  "over 90 days": "άνω των 90 ημερών",
  open: "ανοιχτές",
  oldest: "παλαιότερη",
  d: "η",
  "Send reminder": "Αποστολή υπενθύμισης",
  "Reminder sent": "Η υπενθύμιση στάλθηκε",
  "Couldn't send the reminder": "Δεν ήταν δυνατή η αποστολή της υπενθύμισης",
  "Customer has no email on file": "Ο πελάτης δεν έχει καταχωρημένο email",
  Tip: "Συμβουλή",
  "Add an email to a customer to enable reminders.":
    "Προσθέστε email σε έναν πελάτη για να ενεργοποιήσετε τις υπενθυμίσεις.",
  "Email document": "Αποστολή με email",
  "Document emailed": "Το παραστατικό στάλθηκε με email",
  "Couldn't email the document": "Δεν ήταν δυνατή η αποστολή του παραστατικού",
  "Email is not configured": "Το email δεν έχει ρυθμιστεί",
  "Add a RESEND_API_KEY secret to enable sending. The document was not emailed.":
    "Προσθέστε το μυστικό RESEND_API_KEY για ενεργοποίηση αποστολής. Το παραστατικό δεν στάλθηκε.",
  Recipient: "Παραλήπτης",
  Message: "Μήνυμα",
  "Optional — a default message is used if empty":
    "Προαιρετικό — αν μείνει κενό χρησιμοποιείται προεπιλεγμένο μήνυμα",
  "Send document": "Αποστολή παραστατικού",
  "Sending…": "Αποστολή…",
  Replenish: "Αναπλήρωση",
  "Creating…": "Δημιουργία…",
  "Nothing to replenish": "Δεν υπάρχει τίποτα για αναπλήρωση",
  "No items are below their reorder point.":
    "Κανένα είδος δεν είναι κάτω από το σημείο αναπαραγγελίας.",
  "Low-stock items have no preferred supplier set.":
    "Τα είδη με χαμηλό απόθεμα δεν έχουν προτιμώμενο προμηθευτή.",
  "Draft purchase orders created": "Δημιουργήθηκαν πρόχειρες παραγγελίες",
  "draft(s)": "πρόχειρες",
  "skipped (no supplier)": "παραλείφθηκαν (χωρίς προμηθευτή)",
  "Couldn't create replenishment orders":
    "Δεν ήταν δυνατή η δημιουργία παραγγελιών αναπλήρωσης",
  "Transfer stock": "Μεταφορά αποθέματος",
  "Stock transferred": "Το απόθεμα μεταφέρθηκε",
  "Couldn't transfer stock": "Δεν ήταν δυνατή η μεταφορά αποθέματος",
  "Available at source": "Διαθέσιμο στην πηγή",
  "Destination location": "Τοποθεσία προορισμού",
  "Exceeds available stock": "Υπερβαίνει το διαθέσιμο απόθεμα",
  "Transferring…": "Μεταφορά…",
  "Client registry": "Πελατολόγιο",
  "No registry entries yet": "Δεν υπάρχουν εγγραφές πελατολογίου",
  "Vehicle entries appear here automatically from repair orders and rentals — walk-ins can be added manually.":
    "Οι είσοδοι οχημάτων καταγράφονται αυτόματα από εντολές επισκευής και ενοικιάσεις — οι περαστικοί προστίθενται χειροκίνητα.",
  "Record entry": "Καταγραφή εισόδου",
  "Entry recorded": "Η είσοδος καταγράφηκε",
  "Couldn't record the entry": "Δεν ήταν δυνατή η καταγραφή της εισόδου",
  "Log a vehicle entering the premises (walk-in wash, parking, or a missed automatic entry).":
    "Καταγράψτε όχημα που εισέρχεται στις εγκαταστάσεις (πλύσιμο περαστικού, πάρκινγκ ή είσοδος που δεν καταγράφηκε αυτόματα).",
  "Search by plate or record...": "Αναζήτηση με πινακίδα ή εγγραφή...",
  entries: "εγγραφές",
  Plate: "Πινακίδα",
  Entered: "Είσοδος",
  Exited: "Έξοδος",
  "On premises": "Στις εγκαταστάσεις",
  "Record exit": "Καταγραφή εξόδου",
  "Exit recorded": "Η έξοδος καταγράφηκε",
  "Transmit to AADE": "Διαβίβαση στην ΑΑΔΕ",
  "Transmitted to AADE": "Διαβιβάστηκε στην ΑΑΔΕ",
  "Delete entry": "Διαγραφή εγγραφής",
  "Delete entry?": "Διαγραφή εγγραφής;",
  "Entry deleted": "Η εγγραφή διαγράφηκε",
  "Couldn't delete the entry": "Δεν ήταν δυνατή η διαγραφή της εγγραφής",
  "Only untransmitted entries can be deleted. Corrections to transmitted entries happen at AADE.":
    "Μόνο μη διαβιβασμένες εγγραφές διαγράφονται. Διορθώσεις διαβιβασμένων εγγραφών γίνονται στην ΑΑΔΕ.",
  Rental: "Ενοικίαση",
  Wash: "Πλύσιμο",
  Parking: "Πάρκινγκ",
  "Transmit to myDATA": "Διαβίβαση στο myDATA",
  "Transmit to myDATA?": "Διαβίβαση στο myDATA;",
  "Transmitted to myDATA": "Διαβιβάστηκε στο myDATA",
  "myDATA transmission failed": "Η διαβίβαση στο myDATA απέτυχε",
  "Transmitting…": "Διαβίβαση…",
  "Configure myDATA credentials in Organization Settings first":
    "Ρυθμίστε πρώτα τα διαπιστευτήρια myDATA στις Ρυθμίσεις Οργανισμού",
  "The document will be registered with ΑΑΔΕ and receive a MARK. A registered document cannot be deleted — only cancelled at myDATA.":
    "Το παραστατικό θα καταχωρηθεί στην ΑΑΔΕ και θα λάβει ΜΑΡΚ. Καταχωρημένο παραστατικό δεν διαγράφεται — μόνο ακυρώνεται στο myDATA.",
  "sandbox environment": "περιβάλλον δοκιμών",
  "myDATA credentials saved": "Τα διαπιστευτήρια myDATA αποθηκεύτηκαν",
  "Couldn't save myDATA credentials":
    "Δεν ήταν δυνατή η αποθήκευση των διαπιστευτηρίων myDATA",
  "Documents will transmit to the LIVE ΑΑΔΕ environment.":
    "Τα παραστατικά θα διαβιβάζονται στο ΠΑΡΑΓΩΓΙΚΟ περιβάλλον της ΑΑΔΕ.",
  "Documents will transmit to the ΑΑΔΕ sandbox.":
    "Τα παραστατικά θα διαβιβάζονται στο δοκιμαστικό περιβάλλον της ΑΑΔΕ.",
  "ERP-channel credentials from your ΑΑΔΕ myDATA account. Required before documents can be transmitted.":
    "Διαπιστευτήρια καναλιού ERP από τον λογαριασμό σας myDATA στην ΑΑΔΕ. Απαιτούνται πριν από τη διαβίβαση παραστατικών.",
  "Your myDATA REST API username": "Το όνομα χρήστη myDATA REST API",
  "Subscription key": "Κλειδί συνδρομής",
  Environment: "Περιβάλλον",
  "Sandbox (mydataapidev.aade.gr)":
    "Δοκιμαστικό περιβάλλον (mydataapidev.aade.gr)",
  "Production (mydatapi.aade.gr)": "Παραγωγικό περιβάλλον (mydatapi.aade.gr)",
  "Save credentials": "Αποθήκευση διαπιστευτηρίων",
  "Not configured": "Μη ρυθμισμένο",
  "Payments (IRIS/SEPA)": "Πληρωμές (IRIS/SEPA)",
  "Beneficiary name": "Όνομα δικαιούχου",
  "As registered with your bank": "Όπως έχει δηλωθεί στην τράπεζά σας",
  optional: "προαιρετικό",
  "Save payment settings": "Αποθήκευση στοιχείων πληρωμής",
  "Payment settings saved": "Τα στοιχεία πληρωμής αποθηκεύτηκαν",
  "Couldn't save payment settings":
    "Δεν ήταν δυνατή η αποθήκευση των στοιχείων πληρωμής",
  "Payable documents now print an IRIS/SEPA payment QR.":
    "Τα πληρωτέα παραστατικά τυπώνουν πλέον QR πληρωμής IRIS/SEPA.",
  "The payment QR has been removed from documents.":
    "Το QR πληρωμής αφαιρέθηκε από τα παραστατικά.",
  "Business account details for the payment QR printed on invoices and receipts. Customers scan it with their banking app to pay by IRIS/SEPA transfer with the document's RF reference.":
    "Στοιχεία επαγγελματικού λογαριασμού για το QR πληρωμής στα τιμολόγια και τις αποδείξεις. Οι πελάτες το σκανάρουν με την τραπεζική τους εφαρμογή και πληρώνουν με μεταφορά IRIS/SEPA με τον κωδικό RF του παραστατικού.",
  Sandbox: "Δοκιμαστικό",
  Production: "Παραγωγικό",
  "Issue credit note": "Έκδοση πιστωτικού",
  "Issue credit note?": "Έκδοση πιστωτικού;",
  "Credit note issued": "Το πιστωτικό εκδόθηκε",
  "Couldn't issue the credit note": "Δεν ήταν δυνατή η έκδοση του πιστωτικού",
  "Issuing…": "Έκδοση…",
  "Credit note": "Πιστωτικό τιμολόγιο",
  "Service receipt": "Απόδειξη παροχής υπηρεσιών",
  "A numbered credit note will be issued that fully credits this document. This is a legal document — it can be cancelled afterwards but not edited.":
    "Θα εκδοθεί αριθμημένο πιστωτικό που πιστώνει πλήρως αυτό το παραστατικό. Είναι νόμιμο παραστατικό — μπορεί να ακυρωθεί εκ των υστέρων αλλά όχι να επεξεργαστεί.",
  "Couldn't remove invoice": "Δεν ήταν δυνατή η αφαίρεση του παραστατικού",
  "Failed to remove invoice.": "Αποτυχία αφαίρεσης παραστατικού.",
  "Invoice language updated": "Η γλώσσα του παραστατικού ενημερώθηκε",
  "Couldn't update invoice language":
    "Δεν ήταν δυνατή η ενημέρωση της γλώσσας παραστατικού",
  "Failed to update invoice language.":
    "Αποτυχία ενημέρωσης γλώσσας παραστατικού.",
  "This removes the generated invoice snapshot. The source transaction stays unchanged.":
    "Αφαιρείται το αποθηκευμένο παραστατικό. Η αρχική συναλλαγή παραμένει αμετάβλητη.",
  "Send for invoicing": "Αποστολή για τιμολόγηση",
  "Confirm the invoice details before generating the saved invoice snapshot.":
    "Επιβεβαιώστε τα στοιχεία πριν δημιουργηθεί το αποθηκευμένο παραστατικό.",
  "Confirm the sale details before generating the invoice.":
    "Επιβεβαιώστε τα στοιχεία πώλησης πριν δημιουργηθεί το παραστατικό.",
  "Confirm the rental return details before generating the invoice.":
    "Επιβεβαιώστε τα στοιχεία επιστροφής πριν δημιουργηθεί το παραστατικό.",
  "Invoice created": "Το παραστατικό δημιουργήθηκε",
  "The invoice is ready for preview and download.":
    "Το παραστατικό είναι έτοιμο για προεπισκόπηση και λήψη.",
  "View invoice": "Προβολή παραστατικού",
  "Create invoice": "Δημιουργία παραστατικού",
  "Create Invoice": "Δημιουργία Παραστατικού",
  "Creating...": "Δημιουργία...",
  "Couldn't create invoice": "Δεν ήταν δυνατή η δημιουργία παραστατικού",
  "Failed to create invoice.": "Αποτυχία δημιουργίας παραστατικού.",
  "Issue date is required.": "Η ημερομηνία έκδοσης είναι υποχρεωτική.",
  "Invoice language": "Γλώσσα παραστατικού",
  "Issue date": "Ημερομηνία έκδοσης",
  "Due date": "Ημερομηνία λήξης",
  "Invoice notes": "Σημειώσεις παραστατικού",
  "Sale not found": "Η πώληση δεν βρέθηκε",
  "Repair order not found": "Η εντολή επισκευής δεν βρέθηκε",
  "Rental Agreements": "Συμβόλαια Ενοικίασης",
  "Add Vehicle": "Προσθήκη Οχήματος",
  "Edit Vehicle": "Επεξεργασία Οχήματος",
  "Add Repair Order": "Προσθήκη Εντολής Επισκευής",
  "Edit Repair Order": "Επεξεργασία Εντολής Επισκευής",
  "Add Appointment": "Προσθήκη Ραντεβού",
  "Edit Appointment": "Επεξεργασία Ραντεβού",
  "Add Listing": "Προσθήκη Αγγελίας",
  "Edit Listing": "Επεξεργασία Αγγελίας",
  "Add Rental": "Προσθήκη Ενοικίασης",
  "Edit Rental": "Επεξεργασία Ενοικίασης",
  VIN: "VIN",
  "License Plate": "Πινακίδα",
  Make: "Μάρκα",
  Model: "Μοντέλο",
  Year: "Έτος",
  Trim: "Έκδοση",
  "Body Type": "Αμάξωμα",
  "Fuel Type": "Καύσιμο",
  Transmission: "Κιβώτιο",
  "Engine Size (cc)": "Κυβισμός (cc)",
  "Engine Power (kW)": "Ισχύς (kW)",
  "Drive Type": "Κίνηση",
  Mileage: "Χιλιόμετρα",
  "First Registration": "Πρώτη Κυκλοφορία",
  "Next Service Due": "Επόμενο Σέρβις",
  "Next Service Mileage": "Χιλιόμετρα Επόμενου Σέρβις",
  "MOT / KTEO Due": "ΚΤΕΟ",
  "Insurance Expiry": "Λήξη Ασφαλείας",
  Ownership: "Κυριότητα",
  "Customer-owned": "Πελάτη",
  "Dealer Stock": "Αποθήκη Πωλήσεων",
  "Customer Vehicles": "Οχήματα Πελατών",
  "Active Repair Orders": "Ενεργές Εντολές Επισκευής",
  "Upcoming This Week": "Αυτή την εβδομάδα",
  "Open Appointments": "Ανοιχτά Ραντεβού",
  "Listings Available": "Διαθέσιμες Αγγελίες",
  "Active Rentals": "Ενεργές Ενοικιάσεις",
  "All Vehicles": "Όλα τα Οχήματα",
  "No vehicles yet": "Δεν υπάρχουν οχήματα ακόμα",
  "Add your first vehicle to start tracking service history.":
    "Προσθέστε το πρώτο όχημα για να ξεκινήσετε την παρακολούθηση ιστορικού σέρβις.",
  "No repair orders yet": "Δεν υπάρχουν εντολές επισκευής ακόμα",
  "Open a repair order to track parts, labor and totals.":
    "Ανοίξτε εντολή επισκευής για να καταγράψετε ανταλλακτικά, εργατικά και σύνολα.",
  "No appointments yet": "Δεν υπάρχουν ραντεβού ακόμα",
  "Schedule the first service slot for a vehicle.":
    "Προγραμματίστε το πρώτο ραντεβού για ένα όχημα.",
  "No sales listings yet": "Δεν υπάρχουν αγγελίες ακόμα",
  "List a dealer-stock vehicle to track acquisition and selling price.":
    "Καταχωρήστε όχημα πώλησης για παρακολούθηση κόστους και τιμής πώλησης.",
  "No rental agreements yet": "Δεν υπάρχουν ενοικιάσεις ακόμα",
  "Create the first rental agreement for a fleet vehicle.":
    "Δημιουργήστε το πρώτο συμβόλαιο ενοικίασης για όχημα στόλου.",
  "No invoicing records yet": "Δεν υπάρχουν εγγραφές τιμολόγησης ακόμα",
  "Add a sales listing or rental agreement to track vehicle revenue.":
    "Προσθέστε αγγελία πώλησης ή σύμβαση ενοικίασης για παρακολούθηση εσόδων οχήματος.",
  Petrol: "Βενζίνη",
  Diesel: "Πετρέλαιο",
  Hybrid: "Υβριδικό",
  Electric: "Ηλεκτρικό",
  LPG: "Υγραέριο",
  CNG: "Φυσικό Αέριο",
  Manual: "Χειροκίνητο",
  Automatic: "Αυτόματο",
  CVT: "CVT",
  DCT: "DCT",
  Vehicle: "Όχημα",
  Estimate: "Εκτίμηση",
  "In Progress": "Σε εξέλιξη",
  "Awaiting Parts": "Αναμονή ανταλλακτικών",
  Invoiced: "Τιμολογημένη",
  Scheduled: "Προγραμματισμένο",
  "No Show": "Δεν εμφανίστηκε",
  Reserved: "Κρατημένο",
  Overdue: "Σε καθυστέρηση",
  Available: "Διαθέσιμο",
  Sold: "Πωλήθηκε",
  Withdrawn: "Αποσύρθηκε",
  Diagnosis: "Διάγνωση",
  "MOT / KTEO": "ΚΤΕΟ",
  "Tire Swap": "Αλλαγή Ελαστικών",
  Bodywork: "Φανοποιείο",
  Complaint: "Παρατήρηση πελάτη",
  Recommendation: "Προτάσεις",
  Technician: "Τεχνικός",
  "Select technician": "Επιλογή τεχνικού",
  "Bay / Lift": "Θέση / Ανυψωτήρας",
  "Start Time": "Ώρα έναρξης",
  "End Time": "Ώρα λήξης",
  "Convert to Repair Order": "Μετατροπή σε Εντολή Επισκευής",
  "Complete & Invoice": "Ολοκλήρωση & Τιμολόγηση",
  "Mark Sold": "Σήμανση ως Πωληθέν",
  "Close Rental": "Κλείσιμο Ενοικίασης",
  "Asking Price": "Τιμή Πώλησης",
  "Minimum Price": "Ελάχιστη Τιμή",
  "Acquisition Cost": "Κόστος Απόκτησης",
  "Acquisition Date": "Ημερομηνία Απόκτησης",
  "Acquisition Source": "Πηγή Απόκτησης",
  "Trade-in": "Ανταλλαγή",
  Auction: "Πλειστηριασμός",
  Private: "Ιδιώτης",
  Dealer: "Αντιπρόσωπος",
  "Sold Price": "Τιμή Πώλησης",
  "Sold To": "Πωλήθηκε σε",
  "Sold On": "Ημερομηνία Πώλησης",
  Pickup: "Παραλαβή",
  "Pickup Time": "Ώρα Παραλαβής",
  "Expected Return": "Αναμενόμενη Επιστροφή",
  "Actual Return": "Πραγματική Επιστροφή",
  "Pickup Mileage": "Χιλιόμετρα Παραλαβής",
  "Return Mileage": "Χιλιόμετρα Επιστροφής",
  "Daily Rate": "Ημερήσια Χρέωση",
  Deposit: "Εγγύηση",
  "Deposit Paid": "Εγγύηση πληρώθηκε",
  Refunded: "Επιστροφή χρημάτων",
  "Pickup Location": "Τοποθεσία Παραλαβής",
  "Return Location": "Τοποθεσία Επιστροφής",
  "Damage Notes": "Σημειώσεις Ζημιών",
  "Parts & Labor": "Ανταλλακτικά & Εργατικά",
  "Add Line": "Προσθήκη Γραμμής",
  Labor: "Εργατικά",
  Part: "Ανταλλακτικό",
  Misc: "Διάφορα",
  "VAT Amount": "Ποσό ΦΠΑ",
  "Vehicle is required": "Το όχημα είναι υποχρεωτικό",
  "Customer is required": "Ο πελάτης είναι υποχρεωτικός",
  "VIN must be 17 characters (no I, O, or Q)":
    "Ο VIN πρέπει να είναι 17 χαρακτήρες (χωρίς I, O, Q)",
  "Customer is required for customer-owned vehicles":
    "Ο πελάτης είναι υποχρεωτικός για οχήματα πελατών",
  "Only dealer-stock vehicles can have sales listings":
    "Μόνο οχήματα αποθήκης πωλήσεων μπορούν να έχουν αγγελίες",
  "Only rental-fleet vehicles can be rented":
    "Μόνο οχήματα στόλου μπορούν να ενοικιαστούν",
  "Vehicle has open repair orders": "Το όχημα έχει ανοιχτές εντολές επισκευής",
  "Vehicle has upcoming appointments": "Το όχημα έχει επόμενα ραντεβού",
  "Vehicle has an active rental agreement":
    "Το όχημα έχει ενεργό συμβόλαιο ενοικίασης",
  // Body types
  Hatchback: "Hatchback",
  Sedan: "Sedan",
  "Estate / Wagon": "Στέισον",
  Coupe: "Coupe",
  Convertible: "Κάμπριο",
  SUV: "SUV",
  Crossover: "Crossover",
  MPV: "MPV",
  Van: "Van",
  Minivan: "Minivan",
  Truck: "Φορτηγό",
  Bus: "Λεωφορείο",
  Motorcycle: "Μηχανή",
  // Drive types
  "Front-wheel drive": "Εμπρόσθιοκίνητο",
  "Rear-wheel drive": "Οπισθιοκίνητο",
  "All-wheel drive": "Τετρακίνητο",
  "Four-wheel drive (4×4)": "Τετρακίνητο 4×4",
  // Vehicle dialog tabs
  Identity: "Στοιχεία",
  Specs: "Τεχνικά",
  "Service Intervals": "Διαστήματα Σέρβις",
  Header: "Επικεφαλίδα",
  "Diagnosis & Notes": "Διάγνωση & Σημειώσεις",
  Totals: "Σύνολα",
  Acquisition: "Απόκτηση",
  Schedule: "Πρόγραμμα",
  Pickup_Return: "Παραλαβή / Επιστροφή",
  // Picker labels and helpers
  "Pick a vehicle": "Επιλέξτε όχημα",
  "Pick a customer": "Επιλέξτε πελάτη",
  "Pick a service": "Επιλέξτε υπηρεσία",
  "Pick a part": "Επιλέξτε ανταλλακτικό",
  "Pick a make": "Επιλέξτε μάρκα",
  "Pick a model": "Επιλέξτε μοντέλο",
  "No vehicles found": "Δεν βρέθηκαν οχήματα",
  "No customers found": "Δεν βρέθηκαν πελάτες",
  "No matches": "Δεν υπάρχουν αποτελέσματα",
  "Search vehicles": "Αναζήτηση οχημάτων",
  "Search customers": "Αναζήτηση πελατών",
  "Search services": "Αναζήτηση υπηρεσιών",
  "Search parts": "Αναζήτηση ανταλλακτικών",
  "Search makes": "Αναζήτηση μάρκας",
  "Search models": "Αναζήτηση μοντέλου",
  "Type a custom value": "Γράψτε μια προσαρμοσμένη τιμή",
  "Free text": "Ελεύθερο κείμενο",
  "Add custom...": "Προσθήκη...",
  "Move to": "Μετάβαση σε",
  "Couldn't update": "Αδυναμία ενημέρωσης",
  "No vehicles match your filters": "Κανένα όχημα δεν ταιριάζει με τα φίλτρα",
  "No repair orders match your filters":
    "Καμία εντολή επισκευής δεν ταιριάζει με τα φίλτρα",
  "No appointments match your filters":
    "Κανένα ραντεβού δεν ταιριάζει με τα φίλτρα",
  "No sales listings match your filters":
    "Καμία αγγελία πώλησης δεν ταιριάζει με τα φίλτρα",
  "No rental agreements match your filters":
    "Κανένα συμβόλαιο ενοικίασης δεν ταιριάζει με τα φίλτρα",
  "Add your first repair order to track parts, labor and totals.":
    "Προσθέστε την πρώτη εντολή επισκευής για να καταγράφετε ανταλλακτικά, εργατικά και σύνολα.",
  "Add your first appointment to schedule a service slot.":
    "Προσθέστε το πρώτο ραντεβού για προγραμματισμό σέρβις.",
  "Add your first sales listing to track acquisition and selling price.":
    "Προσθέστε την πρώτη αγγελία πώλησης για να καταγράψετε κόστος απόκτησης και τιμή πώλησης.",
  "Add your first rental agreement for a fleet vehicle.":
    "Προσθέστε το πρώτο συμβόλαιο ενοικίασης για όχημα στόλου.",
  "Create your organization first to start tracking vehicles and service work.":
    "Δημιουργήστε πρώτα τον οργανισμό σας για να ξεκινήσετε την παρακολούθηση οχημάτων και εργασιών σέρβις.",
  "Create your organization first to schedule appointments and configure potential sales.":
    "Δημιουργήστε πρώτα τον οργανισμό σας για να προγραμματίζετε ραντεβού και να ρυθμίζετε πιθανές πωλήσεις.",
  // Vehicle colors
  Black: "Μαύρο",
  White: "Λευκό",
  "Pearl White": "Λευκό μαργαριταρένιο",
  Silver: "Ασημί",
  "Light Grey": "Ανοιχτό γκρι",
  Grey: "Γκρι",
  "Dark Grey": "Σκούρο γκρι",
  Anthracite: "Ανθρακί",
  Champagne: "Σαμπανιζέ",
  Beige: "Μπεζ",
  Cream: "Κρεμ",
  Gold: "Χρυσό",
  Bronze: "Μπρονζέ",
  Brown: "Καφέ",
  Maroon: "Μπορντό",
  Red: "Κόκκινο",
  "Dark Red": "Σκούρο κόκκινο",
  Pink: "Ροζ",
  Orange: "Πορτοκαλί",
  Yellow: "Κίτρινο",
  Lime: "Λαχανί",
  "Light Green": "Ανοιχτό πράσινο",
  Green: "Πράσινο",
  "Dark Green": "Σκούρο πράσινο",
  "British Racing Green": "British Racing Green",
  Turquoise: "Τυρκουάζ",
  "Light Blue": "Γαλάζιο",
  Blue: "Μπλε",
  "Dark Blue": "Σκούρο μπλε",
  Navy: "Navy",
  Purple: "Μωβ",
  Magenta: "Φούξια",
  // Mileage display
  "No mileage recorded yet": "Δεν έχει καταγραφεί χιλιόμετρα ακόμα",
  km: "χλμ",
  "Pick a make first": "Επιλέξτε πρώτα μάρκα",
  "17 characters": "17 χαρακτήρες",
} as const;

const englishAuditTranslations = {
  Dismiss: "Dismiss",
  "Register closure": "Register closure",
  // History page revert toasts — descriptions
  "We couldn't load this action's details. Please try again.":
    "We couldn't load this action's details. Please try again.",
  "The change has been undone and the record restored.":
    "The change has been undone and the record restored.",
  "Already reversed": "Already reversed",
  "This action has already been reversed, so nothing changed.":
    "This action has already been reversed, so nothing changed.",
  "Couldn't reverse this action": "Couldn't reverse this action",
  "Something went wrong while reversing. Please try again.":
    "Something went wrong while reversing. Please try again.",
  // Delete-guard (dependent-aware delete) — blocker labels + dialog copy
  "inventory item": "inventory item",
  "catalog product link": "catalog product link",
  "open purchase order": "open purchase order",
  "product component link": "product component link",
  "linked catalog product": "linked catalog product",
  "sale stock-impact record": "sale stock-impact record",
  "inventory-managed item": "inventory-managed item",
  "sale line": "sale line",
  "supplier link": "supplier link",
  "bundle link": "bundle link",
  "open repair order": "open repair order",
  "upcoming appointment": "upcoming appointment",
  "active rental agreement": "active rental agreement",
  "Resolve these first — they can't be removed automatically":
    "Resolve these first — they can't be removed automatically",
  "These would also be removed:": "These would also be removed:",
  "Deleting this will also remove:": "Deleting this will also remove:",
  "This record is still referenced by other records.":
    "This record is still referenced by other records.",
  dependent: "dependent",
  dependents: "dependents",
  Checking: "Checking",
  // I18n audit additions - shared app strings
  "Command Palette": "Command Palette",
  "Search for actions, pages, and more": "Search for actions, pages, and more",
  "Deleting organization...": "Deleting organization...",
  "Your role changed": "Your role changed",
  "Your permissions changed in {{organization}}.":
    "Your permissions changed in {{organization}}.",
  "Your organization permissions changed.":
    "Your organization permissions changed.",
  "You were removed from an organization":
    "You were removed from an organization",
  "Your access to {{organization}} was removed.":
    "Your access to {{organization}} was removed.",
  "Your organization access was removed.":
    "Your organization access was removed.",
  "{{organization}} was deleted.": "{{organization}} was deleted.",
  "An organization you were using was deleted.":
    "An organization you were using was deleted.",
  "New invitation": "New invitation",
  "You have been invited to join {{organization}}.":
    "You have been invited to join {{organization}}.",
  "You received a new organization invitation.":
    "You received a new organization invitation.",
  "Invitation cancelled": "Invitation cancelled",
  "An invitation for {{organization}} was cancelled.":
    "An invitation for {{organization}} was cancelled.",
  "An organization invitation was cancelled.":
    "An organization invitation was cancelled.",
  "Your invitation to {{organization}} was accepted.":
    "Your invitation to {{organization}} was accepted.",
  "An invitation was accepted.": "An invitation was accepted.",
  "Invitation declined": "Invitation declined",
  "Your invitation to {{organization}} was declined.":
    "Your invitation to {{organization}} was declined.",
  "An invitation was declined.": "An invitation was declined.",
  "Session ended": "Session ended",
  "This session was revoked. Please sign in again.":
    "This session was revoked. Please sign in again.",
  "Your organization access is now active.":
    "Your organization access is now active.",
  "The invitation has been removed from your list.":
    "The invitation has been removed from your list.",
  "Pending organization invitations": "Pending organization invitations",
  "Invited by": "Invited by",
  Sent: "Sent",
  Expires: "Expires",
  Slug: "Slug",
  "Accept invitation": "Accept invitation",
  "Decline invitation": "Decline invitation",
  "Skip for now": "Skip for now",
  "Create your organization to unlock this area":
    "Create your organization to unlock this area",
  "You are still signed in. Create an organization first to load business data, tables and workflows.":
    "You are still signed in. Create an organization first to load business data, tables and workflows.",
  "Create organization": "Create organization",
  "No organization yet": "No organization yet",
  "Failed to switch organization": "Failed to switch organization",
  "Active organization": "Active organization",
  "You can keep browsing the app shell, but you need an organization before business data can load.":
    "You can keep browsing the app shell, but you need an organization before business data can load.",
  "Switch organization": "Switch organization",
  "Create new organization": "Create new organization",
  "You stay logged in even without an organization.":
    "You stay logged in even without an organization.",
  "Passwords match": "Passwords match",
  "Unable to load this section": "Unable to load this section",
  "A connection issue prevented the page from loading. This is usually temporary.":
    "A connection issue prevented the page from loading. This is usually temporary.",
  "Connection lost": "Connection lost",
  "You can refresh now to try reconnecting, or continue in offline mode using local data.":
    "You can refresh now to try reconnecting, or continue in offline mode using local data.",
  "Business changes cannot be saved while offline. Reconnect before creating, editing, or deleting records.":
    "Business changes cannot be saved while offline. Reconnect before creating, editing, or deleting records.",
  "Cached data may be stale and will refresh automatically when the connection returns.":
    "Cached data may be stale and will refresh automatically when the connection returns.",
  "Go offline": "Go offline",
  "Update required": "Update required",
  "A new version of LM Korvin is available. Refresh now to continue with the latest version.":
    "A new version of LM Korvin is available. Refresh now to continue with the latest version.",
  "Current version": "Current version",
  "Available version": "Available version",
  "Refresh now": "Refresh now",
  "Refreshing...": "Refreshing...",
  "App version": "App version",
  Command: "Command",
  "Command dialog": "Command dialog",
  "No data available.": "No data available.",
  "Open user menu": "Open user menu",
  "Rounded corners": "Rounded corners",
  "Sharp corners": "Sharp corners",
  "No bills yet": "No bills yet",
  "Add your first bill to start tracking payables, due dates and balances.":
    "Add your first bill to start tracking payables, due dates and balances.",
  "No bills match your search": "No bills match your search",
  "Try adjusting your search to find what you need.":
    "Try adjusting your search to find what you need.",
  "Bill removed": "Bill removed",
  "The entry has been removed from Core successfully.":
    "The entry has been removed from Core successfully.",
  "This entry will be deleted if it is still a draft. Otherwise it will be cancelled and removed from Core.":
    "This entry will be deleted if it is still a draft. Otherwise it will be cancelled and removed from Core.",
  "Amount is managed from Suppliers & Orders for item-based orders.":
    "Amount is managed from Suppliers & Orders for item-based orders.",
  "Purchase order saved successfully": "Purchase order saved successfully",
  "Add your first supplier to connect bills, contact details and payment history.":
    "Add your first supplier to connect bills, contact details and payment history.",
  "Cannot delete supplier with open purchase orders":
    "Cannot delete supplier with open purchase orders",
  "Cannot delete supplier with linked inventory items":
    "Cannot delete supplier with linked inventory items",
  "No suppliers match your search": "No suppliers match your search",
  Reservation: "Reservation",
  Listing: "Listing",
  "No bookings yet": "No bookings yet",
  "Add your first booking to start tracking guest stays and revenue.":
    "Add your first booking to start tracking guest stays and revenue.",
  "No bookings match your search": "No bookings match your search",
  "Add your first customer to start building purchase history and reporting.":
    "Add your first customer to start building purchase history and reporting.",
  "Try adjusting your search or filters to find what you need.":
    "Try adjusting your search or filters to find what you need.",
  "Couldn't submit request": "Couldn't submit request",
  "Please add a title before submitting.":
    "Please add a title before submitting.",
  "Feature request submitted": "Feature request submitted",
  "Thanks for sharing your idea.": "Thanks for sharing your idea.",
  "Failed to submit feature request": "Failed to submit feature request",
  "Feature Request": "Feature Request",
  Title: "Title",
  "Brief summary of your idea": "Brief summary of your idea",
  "Describe the feature in detail...": "Describe the feature in detail...",
  Priority: "Priority",
  Low: "Low",
  Medium: "Medium",
  High: "High",
  Submit: "Submit",
  "Couldn't submit report": "Couldn't submit report",
  "Bug report submitted": "Bug report submitted",
  "Thanks for reporting the issue.": "Thanks for reporting the issue.",
  "Failed to submit bug report": "Failed to submit bug report",
  "Bug Report": "Bug Report",
  "Brief summary of the issue": "Brief summary of the issue",
  "Steps to reproduce, expected vs actual behavior...":
    "Steps to reproduce, expected vs actual behavior...",
  Severity: "Severity",
  Critical: "Critical",
  "Add categories to organize your inventory items and keep product lists easy to scan.":
    "Add categories to organize your inventory items and keep product lists easy to scan.",
  "Edit category": "Edit category",
  "Add your first inventory item to start tracking stock levels.":
    "Add your first inventory item to start tracking stock levels.",
  "No inventory items match your filters":
    "No inventory items match your filters",
  "No stock movements yet": "No stock movements yet",
  "Inventory changes will appear here as items are received, sold or adjusted.":
    "Inventory changes will appear here as items are received, sold or adjusted.",
  "No stock movements match your filters":
    "No stock movements match your filters",
  Resources: "Resources",
  Soon: "Soon",
  Privacy: "Privacy",
  Terms: "Terms",
  Beta: "Beta",
  "Create your first purchase order to track incoming stock and supplier commitments.":
    "Create your first purchase order to track incoming stock and supplier commitments.",
  "No purchase orders match your filters":
    "No purchase orders match your filters",
  "Loading sales...": "Loading sales...",
  "No sales records yet": "No sales records yet",
  "Add your first sales entry to start tracking daily totals and cash reconciliation.":
    "Add your first sales entry to start tracking daily totals and cash reconciliation.",
  "No sales records match your search": "No sales records match your search",
  Greek: "Greek",
  English: "English",
  "Greek (Ελληνικά)": "Greek (Ελληνικά)",
  "LM Korvin logo": "LM Korvin logo",
  "Supplier details": "Supplier details",
  "Add your first supplier to start tracking sourcing, pricing and performance.":
    "Add your first supplier to start tracking sourcing, pricing and performance.",
  "No suppliers match your filters": "No suppliers match your filters",
  "Create your organization first to start recording suppliers, sales and bills.":
    "Create your organization first to start recording suppliers, sales and bills.",
  "Add your first supplier to start managing bills and payment history.":
    "Add your first supplier to start managing bills and payment history.",
  "Record your first daily sale to start tracking revenue and register variance.":
    "Record your first daily sale to start tracking revenue and register variance.",
  "Add your first bill to start tracking supplier payables and due dates.":
    "Add your first bill to start tracking supplier payables and due dates.",
  "1M": "1M",
  "3M": "3M",
  "6M": "6M",
  "12M": "12M",
  "7D": "7D",
  "30D": "30D",
  "1Y": "1Y",
  All: "All",
  "Search locations...": "Search locations...",
  Ranges: "Ranges",
  "Amount ranges": "Amount ranges",
  Reset: "Reset",
  filter: "filter",
  filters: "filters",
  "This step expired. Please start again.":
    "This step expired. Please start again.",
  "Failed to send code": "Failed to send code",
  "Sign-in is taking too long. Please try again.":
    "Sign-in is taking too long. Please try again.",
  "Refreshing your session is taking too long. Please try again.":
    "Refreshing your session is taking too long. Please try again.",
  "Loading your account is taking too long. Please try again.":
    "Loading your account is taking too long. Please try again.",
  "Passkey sign-in is taking too long. Please try again.":
    "Passkey sign-in is taking too long. Please try again.",
  "Sending the verification code is taking too long. Please try again.":
    "Sending the verification code is taking too long. Please try again.",
  "Signing in with the verification code is taking too long. Please try again.":
    "Signing in with the verification code is taking too long. Please try again.",
  "Resending the verification code is taking too long. Please try again.":
    "Resending the verification code is taking too long. Please try again.",
  "Checking password reset availability is taking too long. Please try again.":
    "Checking password reset availability is taking too long. Please try again.",
  "Sending the reset code is taking too long. Please try again.":
    "Sending the reset code is taking too long. Please try again.",
  "Verifying the reset code is taking too long. Please try again.":
    "Verifying the reset code is taking too long. Please try again.",
  "Resending the reset code is taking too long. Please try again.":
    "Resending the reset code is taking too long. Please try again.",
  "Resetting your password is taking too long. Please try again.":
    "Resetting your password is taking too long. Please try again.",
  "Sign-up is taking too long. Please try again.":
    "Sign-up is taking too long. Please try again.",
  "Finalizing your session is taking too long. Please try again.":
    "Finalizing your session is taking too long. Please try again.",
  "Google Gmail API": "Google Gmail API",
  "Airbnb & Booking.com": "Airbnb & Booking.com",
  Sector: "Sector",
  "No templates available right now": "No templates available right now",
  "Your catalog is empty": "Your catalog is empty",
  "No catalog entries match your filters":
    "No catalog entries match your filters",
  templates: "templates",
  "catalog entries": "catalog entries",
  "Order book": "Order book",
  "Expense ledger": "Expense ledger",
  Display: "Display",
  "Topic library": "Topic library",
  "Working hours": "Working hours",
  "Booking page setup": "Booking page setup",
  "Stock list": "Stock list",
  "Category tree": "Category tree",
  "Movement log": "Movement log",
  Fleet: "Fleet",
  "Workshop jobs": "Workshop jobs",
  "Service bookings": "Service bookings",
  "Issued documents": "Issued documents",
  "Owner records": "Owner records",
  "Client book": "Client book",
  "Team roster": "Team roster",
  "Quote log": "Quote log",
  "Sales ledger": "Sales ledger",
  "Reservation book": "Reservation book",
  "Closing log": "Closing log",
  Period: "Period",
  "Inventory only": "Inventory only",
  "Everyone you buy from, with contact, tax and payment details in one place.":
    "Everyone you buy from, with contact, tax and payment details in one place.",
  "Every purchase order from draft to received, with totals and receiving progress.":
    "Every purchase order from draft to received, with totals and receiving progress.",
  "Supplier bills and recurring charges, with payment status and balances.":
    "Supplier bills and recurring charges, with payment status and balances.",
  "Signup failed. Please refresh the page and try again.":
    "Signup failed. Please refresh the page and try again.",
  "Create your organization first to unlock bookings and platform integrations.":
    "Create your organization first to unlock bookings and platform integrations.",
  "Collapse Booking.com Integration": "Collapse Booking.com Integration",
  "Expand Booking.com Integration": "Expand Booking.com Integration",
  "Collapse Airbnb Integration": "Collapse Airbnb Integration",
  "Expand Airbnb Integration": "Expand Airbnb Integration",
  "Loading bookings": "Loading bookings",
  "Booking records are being prepared.": "Booking records are being prepared.",
  "Create your organization first to start building customer records and sales history.":
    "Create your organization first to start building customer records and sales history.",
  "Time Period": "Time Period",
  "No customer sales yet": "No customer sales yet",
  "Record your first customer sale to unlock transaction history and reporting.":
    "Record your first customer sale to unlock transaction history and reporting.",
  "Failed to cancel invitation": "Failed to cancel invitation",
  "Failed to save settings": "Failed to save settings",
  "name@example.com": "name@example.com",
  "Pending Invitations": "Pending Invitations",
  "Track open invitations and cancel them if needed":
    "Track open invitations and cancel them if needed",
  "No pending invitations": "No pending invitations",
  Inviter: "Inviter",
  "Cancel invitation": "Cancel invitation",

  // I18n audit additions - dictionary drift
  "Verify Your Password": "Verify Your Password",
  "Enter your password to save changes": "Enter your password to save changes",

  // Calendar operation
  Calendar: "Calendar",
  "Plan and review operational dates across every module":
    "Plan and review operational dates across every module",
  "Plan and review operational dates across every module.":
    "Plan and review operational dates across every module.",
  "Operations schedule": "Operations schedule",
  "Visible Events": "Visible Events",
  "All Events": "All Events",
  "Upcoming Events": "Upcoming Events",
  "Selected Calendars": "Selected Calendars",
  "Search events": "Search events",
  "Calendar filters": "Calendar filters",
  "Calendar views": "Calendar views",
  "Show all calendars": "Show all calendars",
  "New Calendar": "New Calendar",
  "Calendar name": "Calendar name",
  "Calendar color": "Calendar color",
  "Calendar name is required": "Calendar name is required",
  "Search events and choose the calendars shown above.":
    "Search events and choose the calendars shown above.",
  Calendars: "Calendars",
  events: "events",
  "Select All": "Select All",
  Clear: "Clear",
  "Selected only": "Selected only",
  Previous: "Previous",
  Today: "Today",
  Next: "Next",
  Month: "Month",
  Week: "Week",
  Day: "Day",
  Agenda: "Agenda",
  "Day Timeline": "Day Timeline",
  "Week Timeline": "Week Timeline",
  "Month Timeline": "Month Timeline",
  "No events match the current calendar selection.":
    "No events match the current calendar selection.",
  "Add Event": "Add Event",
  "Edit Event": "Edit Event",
  "Create a standalone calendar event.": "Create a standalone calendar event.",
  "Create a calendar event or repeating series.":
    "Create a calendar event or repeating series.",
  "Event title": "Event title",
  Color: "Color",
  "All-day event": "All-day event",
  Repeats: "Repeats",
  "Does not repeat": "Does not repeat",
  Daily: "Daily",
  Weekly: "Weekly",
  Monthly: "Monthly",
  Yearly: "Yearly",
  "Repeat every": "Repeat every",
  Ends: "Ends",
  Never: "Never",
  "On date": "On date",
  "After occurrences": "After occurrences",
  "Repeat until": "Repeat until",
  Occurrences: "Occurrences",
  Repeating: "Repeating",
  "Event details": "Event details",
  "Save Event": "Save Event",
  "Event updated": "Event updated",
  "Event created": "Event created",
  "Event deleted": "Event deleted",
  "Failed to save event. Please try again.":
    "Failed to save event. Please try again.",
  "Failed to delete event. Please try again.":
    "Failed to delete event. Please try again.",
  "Export Calendar": "Export Calendar",
  "Choose calendars to export.": "Choose calendars to export.",
  "Separate files": "Separate files",
  "Select at least one calendar": "Select at least one calendar",
  "Calendar export ready": "Calendar export ready",
  "Open Source": "Open Source",
  Record: "Record",
  "All-day": "All-day",
  Timed: "Timed",
  "Start date is required": "Start date is required",
  "Title is required": "Title is required",
  "Repeat end date is required": "Repeat end date is required",
  "Edit repeating events from the event dialog.":
    "Edit repeating events from the event dialog.",
  "Create your organization first to use the operations calendar.":
    "Create your organization first to use the operations calendar.",
  "Custom Events": "Custom Events",

  // Toast notification descriptions and unified titles
  "Your updates have been saved.": "Your updates have been saved.",
  "The item has been removed.": "The item has been removed.",
  "The invoice has been created successfully.":
    "The invoice has been created successfully.",
  "The invoice language has been updated.":
    "The invoice language has been updated.",
  "The invoice has been removed.": "The invoice has been removed.",
  "The event has been added to your calendar.":
    "The event has been added to your calendar.",
  "The event has been updated.": "The event has been updated.",
  "The event has been removed from your calendar.":
    "The event has been removed from your calendar.",
  "Your calendar export is ready to download.":
    "Your calendar export is ready to download.",
  "The appointment is now a repair order.":
    "The appointment is now a repair order.",
  "Couldn't save event": "Couldn't save event",
  "Couldn't delete event": "Couldn't delete event",
  "Couldn't update event": "Couldn't update event",
  "Couldn't export": "Couldn't export",
  "Title is required.": "Title is required.",
  "Start date is required.": "Start date is required.",
  "Calendar name is required.": "Calendar name is required.",
  "Repeat end date is required.": "Repeat end date is required.",
  "Select at least one calendar to export.":
    "Select at least one calendar to export.",
} as const;

const greekAuditTranslations = {
  Dismiss: "Απόρριψη",
  "Register closure": "Κλείσιμο ταμείου",
  // History page revert toasts — descriptions
  "We couldn't load this action's details. Please try again.":
    "Δεν ήταν δυνατή η φόρτωση των λεπτομερειών αυτής της ενέργειας. Δοκιμάστε ξανά.",
  "The change has been undone and the record restored.":
    "Η αλλαγή αναιρέθηκε και η εγγραφή επαναφέρθηκε.",
  "Already reversed": "Έχει ήδη αναιρεθεί",
  "This action has already been reversed, so nothing changed.":
    "Αυτή η ενέργεια έχει ήδη αναιρεθεί, οπότε δεν άλλαξε τίποτα.",
  "Couldn't reverse this action":
    "Δεν ήταν δυνατή η αναίρεση αυτής της ενέργειας",
  "Something went wrong while reversing. Please try again.":
    "Κάτι πήγε στραβά κατά την αναίρεση. Δοκιμάστε ξανά.",
  // Delete-guard (dependent-aware delete) — blocker labels + dialog copy
  // ("inventory item" already defined below)
  "catalog product link": "σύνδεσμος προϊόντος καταλόγου",
  "open purchase order": "ανοιχτή παραγγελία αγοράς",
  "product component link": "σύνδεσμος εξαρτήματος προϊόντος",
  "linked catalog product": "συνδεδεμένο προϊόν καταλόγου",
  "sale stock-impact record": "εγγραφή κίνησης αποθέματος πώλησης",
  "inventory-managed item": "είδος διαχείρισης αποθέματος",
  "sale line": "γραμμή πώλησης",
  "supplier link": "σύνδεσμος προμηθευτή",
  "bundle link": "σύνδεσμος πακέτου",
  "open repair order": "ανοιχτή εντολή επισκευής",
  "upcoming appointment": "επερχόμενο ραντεβού",
  "active rental agreement": "ενεργή συμφωνία ενοικίασης",
  "Resolve these first — they can't be removed automatically":
    "Επιλύστε πρώτα αυτά — δεν μπορούν να αφαιρεθούν αυτόματα",
  "These would also be removed:": "Θα αφαιρεθούν επίσης:",
  "Deleting this will also remove:": "Η διαγραφή θα αφαιρέσει επίσης:",
  "This record is still referenced by other records.":
    "Αυτή η εγγραφή εξακολουθεί να αναφέρεται από άλλες εγγραφές.",
  dependent: "εξαρτώμενο",
  dependents: "εξαρτώμενα",
  Checking: "Έλεγχος",
  // Operations → History (activity log + reversal)
  History: "Ιστορικό",
  "Review every action taken and reverse changes":
    "Δείτε κάθε ενέργεια και αναιρέστε αλλαγές",
  "Every action taken in your organization. Owners and admins can reverse a change when nothing depends on it.":
    "Κάθε ενέργεια στον οργανισμό σας. Οι ιδιοκτήτες και διαχειριστές μπορούν να αναιρέσουν μια αλλαγή όταν τίποτα δεν εξαρτάται από αυτήν.",
  action: "ενέργεια",
  actions: "ενέργειες",
  "All actions": "Όλες οι ενέργειες",
  Action: "Ενέργεια",
  Type: "Τύπος",
  "Search by entity, ID or person…": "Αναζήτηση ανά οντότητα, ID ή άτομο…",
  "No matching actions": "Καμία αντίστοιχη ενέργεια",
  "Try adjusting your search or filters.":
    "Δοκιμάστε να προσαρμόσετε την αναζήτηση ή τα φίλτρα.",
  "Total actions": "Σύνολο ενεργειών",
  Reversible: "Αναιρέσιμες",
  "Last 24 hours": "Τελευταίες 24 ώρες",
  "No activity recorded yet.": "Δεν έχει καταγραφεί καμία ενέργεια ακόμη.",
  "Actions taken across your organization will appear here as they happen.":
    "Οι ενέργειες στον οργανισμό σας θα εμφανίζονται εδώ καθώς συμβαίνουν.",
  Reverse: "Αναίρεση",
  "Reverse action?": "Αναίρεση ενέργειας;",
  "Checking dependencies…": "Έλεγχος εξαρτήσεων…",
  "Can't reverse — other records depend on it":
    "Δεν γίνεται αναίρεση — άλλες εγγραφές εξαρτώνται από αυτήν",
  "Remove or reverse those first, then try again.":
    "Αφαιρέστε ή αναιρέστε πρώτα εκείνες και δοκιμάστε ξανά.",
  "Reversing…": "Αναίρεση…",
  Reversed: "Αναιρέθηκε",
  Unknown: "Άγνωστο",
  "Action reversed": "Η ενέργεια αναιρέθηκε",
  "This action has already been reversed.":
    "Αυτή η ενέργεια έχει ήδη αναιρεθεί.",
  "Couldn't check this action":
    "Δεν ήταν δυνατός ο έλεγχος αυτής της ενέργειας",
  "This action couldn't be reversed.":
    "Δεν ήταν δυνατή η αναίρεση αυτής της ενέργειας.",
  "This entry no longer exists.": "Αυτή η εγγραφή δεν υπάρχει πλέον.",
  "This kind of action can't be reversed here — undo it from its own page.":
    "Αυτό το είδος ενέργειας δεν αναιρείται εδώ — αναιρέστε το από τη δική του σελίδα.",
  "A reversal can't itself be reversed.":
    "Μια αναίρεση δεν μπορεί να αναιρεθεί.",
  "This removes the record that was created.":
    "Αυτό αφαιρεί την εγγραφή που δημιουργήθηκε.",
  "This restores the values from before the change.":
    "Αυτό επαναφέρει τις τιμές πριν από την αλλαγή.",
  "This restores the deleted record.":
    "Αυτό επαναφέρει τη διαγραμμένη εγγραφή.",
  "This cancels the invoice. The numbered document is kept and marked as cancelled.":
    "Αυτό ακυρώνει το τιμολόγιο. Το αριθμημένο παραστατικό διατηρείται και επισημαίνεται ως ακυρωμένο.",
  // action labels
  Created: "Δημιουργήθηκε",
  Updated: "Ενημερώθηκε",
  Deleted: "Διαγράφηκε",
  // entity type labels
  Customer: "Πελάτης",
  Vehicle: "Όχημα",
  "Inventory item": "Είδος αποθέματος",
  Supplier: "Προμηθευτής",
  Category: "Κατηγορία",
  "Product / service": "Προϊόν / υπηρεσία",
  Sale: "Πώληση",
  Invoice: "Τιμολόγιο",
  "Purchase order": "Παραγγελία αγοράς",
  Appointment: "Ραντεβού",
  "Repair order": "Εντολή επισκευής",
  Booking: "Κράτηση",
  Rental: "Ενοικίαση",
  "Vehicle listing": "Αγγελία οχήματος",
  // blocker kinds (returned by the reversal engine)
  sale: "πώληση",
  "POS sale": "πώληση POS",
  "repair order": "εντολή επισκευής",
  appointment: "ραντεβού",
  "vehicle sale": "πώληση οχήματος",
  rental: "ενοικίαση",
  "purchase order": "παραγγελία αγοράς",
  "inventory item": "είδος αποθέματος",
  "item link": "σύνδεση είδους",
  "product link": "σύνδεση προϊόντος",
  bundle: "πακέτο",
  "tax submission": "υποβολή φόρου",
  "myDATA submission": "υποβολή myDATA",
  "trade-in": "ανταλλαγή",
  invoice: "τιμολόγιο",
  vehicle: "όχημα",
  "sale stock impact": "επίδραση αποθέματος πώλησης",
  "order line": "γραμμή παραγγελίας",
  "repair line": "γραμμή επισκευής",
  "product component": "συστατικό προϊόντος",
  receipt: "παραλαβή",
  "received stock": "παραληφθέν απόθεμα",
  "consumed part": "αναλωμένο ανταλλακτικό",
  "invoiced repair order": "τιμολογημένη εντολή επισκευής",
  // Barcode camera scanner (inventory dialogs)
  "Scan barcode": "Σάρωση barcode",
  "Point the camera at the barcode.": "Στρέψτε την κάμερα στο barcode.",
  "Starting camera…": "Εκκίνηση κάμερας…",
  "Camera access denied": "Η πρόσβαση στην κάμερα απορρίφθηκε",
  "Allow camera access in your browser settings and try again.":
    "Επιτρέψτε την πρόσβαση στην κάμερα από τις ρυθμίσεις του προγράμματος περιήγησης και δοκιμάστε ξανά.",
  "No camera found": "Δεν βρέθηκε κάμερα",
  "No usable camera was found on this device.":
    "Δεν βρέθηκε διαθέσιμη κάμερα σε αυτή τη συσκευή.",
  "Couldn't start the camera": "Δεν ήταν δυνατή η εκκίνηση της κάμερας",
  "Camera is not supported in this browser.":
    "Η κάμερα δεν υποστηρίζεται σε αυτό το πρόγραμμα περιήγησης.",
  // B.R.O. agent (Business Records Orchestrator)
  "Business Records Orchestrator": "Ενορχηστρωτής Επιχειρηματικών Εγγραφών",
  "Open B.R.O.": "Άνοιγμα B.R.O.",
  "Ask B.R.O. about your business": "Ρωτήστε τον B.R.O. για την επιχείρησή σας",
  "New chat": "Νέα συνομιλία",
  "B.R.O. replied": "Ο B.R.O. απάντησε",
  "You have a new message from B.R.O.": "Έχετε νέο μήνυμα από τον B.R.O.",
  "Open chat": "Άνοιγμα συνομιλίας",
  "Recent chats": "Πρόσφατες συνομιλίες",
  Assistant: "Βοηθός",
  Conversations: "Συνομιλίες",
  "Awaiting your review": "Αναμένουν τον έλεγχό σας",
  "Tokens used today": "Tokens που χρησιμοποιήθηκαν σήμερα",
  "Tokens remaining": "Tokens που απομένουν",
  "Back to chat": "Επιστροφή στη συνομιλία",
  "No conversations yet": "Δεν υπάρχουν συνομιλίες ακόμη",
  "Untitled chat": "Συνομιλία χωρίς τίτλο",
  "just now": "μόλις τώρα",
  "Awaiting you": "Αναμένει εσάς",
  "In progress": "Σε εξέλιξη",
  "I can look up your customers, stock, sales, invoices and more.":
    "Μπορώ να αναζητήσω πελάτες, απόθεμα, πωλήσεις, τιμολόγια και άλλα.",
  "Ask B.R.O. anything about your business…":
    "Ρωτήστε τον B.R.O. οτιδήποτε για την επιχείρησή σας…",
  "Thinking…": "Σκέφτομαι…",
  "B.R.O. is thinking…": "Ο B.R.O. σκέφτεται…",
  "B.R.O. is working…": "Ο B.R.O. εργάζεται…",
  "B.R.O. is looking things up…": "Ο B.R.O. αναζητά στοιχεία…",
  "Approve or decline above to continue":
    "Εγκρίνετε ή απορρίψτε παραπάνω για να συνεχίσετε",
  result: "αποτέλεσμα",
  "B.R.O. failed to respond.": "Ο B.R.O. δεν μπόρεσε να απαντήσει.",
  "B.R.O. can only see this organization's data. It can make mistakes — double-check important results.":
    "Ο B.R.O. βλέπει μόνο τα δεδομένα αυτού του οργανισμού. Μπορεί να κάνει λάθη — ελέγξτε τα σημαντικά αποτελέσματα.",
  "How many customers do we have?": "Πόσους πελάτες έχουμε;",
  "Which items are low on stock?": "Ποια είδη έχουν χαμηλό απόθεμα;",
  "Show me the latest invoices": "Δείξε μου τα τελευταία τιμολόγια",
  "What happened in the last few actions?":
    "Τι έγινε στις τελευταίες ενέργειες;",
  "Add a new supplier and log a paid bill from an invoice":
    "Πρόσθεσε νέο προμηθευτή και κατέγραψε πληρωμένο λογαριασμό από ένα τιμολόγιο",
  "Add these products to inventory and set their selling prices":
    "Πρόσθεσε αυτά τα προϊόντα στο απόθεμα και όρισε τις τιμές πώλησής τους",
  "Record a customer sale with several items and issue its invoice":
    "Κατέγραψε μια πώληση πελάτη με πολλά είδη και έκδωσε το τιμολόγιό της",
  "Import a batch of receipts and post the suppliers, stock and bills":
    "Εισήγαγε μια παρτίδα αποδείξεων και καταχώρησε προμηθευτές, απόθεμα και λογαριασμούς",
  "B.R.O. is not available.": "Ο B.R.O. δεν είναι διαθέσιμος.",
  // B.R.O. tool status labels
  "Looking up customers": "Αναζήτηση πελατών",
  "Looking up products & services": "Αναζήτηση προϊόντων & υπηρεσιών",
  "Looking up inventory": "Αναζήτηση αποθέματος",
  "Checking low stock": "Έλεγχος χαμηλού αποθέματος",
  "Looking up suppliers": "Αναζήτηση προμηθευτών",
  "Looking up purchase orders": "Αναζήτηση παραγγελιών αγοράς",
  "Looking up sales": "Αναζήτηση πωλήσεων",
  "Looking up invoices": "Αναζήτηση τιμολογίων",
  "Looking up vehicles": "Αναζήτηση οχημάτων",
  "Looking up repair orders": "Αναζήτηση εντολών επισκευής",
  "Looking up appointments": "Αναζήτηση ραντεβού",
  "Reviewing recent activity": "Έλεγχος πρόσφατης δραστηριότητας",
  "Saving customer": "Αποθήκευση πελάτη",
  "Saving supplier": "Αποθήκευση προμηθευτή",
  "Saving inventory item": "Αποθήκευση είδους αποθέματος",
  "Recording stock movement": "Καταγραφή κίνησης αποθέματος",
  "Saving product / service": "Αποθήκευση προϊόντος / υπηρεσίας",
  "Recording expense bill": "Καταγραφή λογαριασμού εξόδου",
  // B.R.O. write confirmation
  "B.R.O. wants to make this change:":
    "Ο B.R.O. θέλει να κάνει αυτή την αλλαγή:",
  "B.R.O. wants to make these changes:":
    "Ο B.R.O. θέλει να κάνει αυτές τις αλλαγές:",
  Approve: "Έγκριση",
  "Approve all": "Έγκριση όλων",
  Decline: "Απόρριψη",
  "Decision recorded.": "Η απόφαση καταγράφηκε.",
  "Create customer": "Δημιουργία πελάτη",
  "Update customer": "Ενημέρωση πελάτη",
  "Create supplier": "Δημιουργία προμηθευτή",
  "Update supplier": "Ενημέρωση προμηθευτή",
  "Create inventory item": "Δημιουργία είδους αποθέματος",
  "Update inventory item": "Ενημέρωση είδους αποθέματος",
  "Record stock movement": "Καταγραφή κίνησης αποθέματος",
  "Add product / service": "Προσθήκη προϊόντος / υπηρεσίας",
  "Update product / service": "Ενημέρωση προϊόντος / υπηρεσίας",
  "Record expense bill": "Καταγραφή λογαριασμού εξόδου",
  "Update expense bill": "Ενημέρωση λογαριασμού εξόδου",
  Movement: "Κίνηση",
  // B.R.O. attachments
  "Attach files": "Επισύναψη αρχείων",
  "Remove attachment": "Αφαίρεση συνημμένου",
  "Couldn't attach file": "Δεν ήταν δυνατή η επισύναψη του αρχείου",
  // B.R.O. bulk import
  "Bulk import": "Μαζική εισαγωγή",
  files: "αρχεία",
  "Reading documents…": "Ανάγνωση παραστατικών…",
  failed: "απέτυχαν",
  new: "νέος",
  exists: "υπάρχει",
  "new item": "νέο είδος",
  restock: "αναπλήρωση",
  "possible duplicate": "πιθανό διπλότυπο",
  "Apply import": "Εφαρμογή εισαγωγής",
  applied: "εφαρμόστηκαν",
  "Bulk import failed": "Η μαζική εισαγωγή απέτυχε",
  paid: "εξοφλημένο",
  unpaid: "ανεξόφλητο",
  partial: "μερική εξόφληση",
  "Stock items": "Είδη αποθέματος",
  // I18n audit additions - shared app strings
  "Command Palette": "Παλέτα Εντολών",
  "Search for actions, pages, and more":
    "Αναζητήστε ενέργειες, σελίδες και άλλα",
  "Deleting organization...": "Διαγραφή οργανισμού...",
  "Your role changed": "Ο ρόλος σας άλλαξε",
  "Your permissions changed in {{organization}}.":
    "Τα δικαιώματά σας άλλαξαν στον οργανισμό {{organization}}.",
  "Your organization permissions changed.":
    "Τα δικαιώματά σας στον οργανισμό άλλαξαν.",
  "You were removed from an organization": "Αφαιρεθήκατε από έναν οργανισμό",
  "Your access to {{organization}} was removed.":
    "Η πρόσβασή σας στον οργανισμό {{organization}} αφαιρέθηκε.",
  "Your organization access was removed.":
    "Η πρόσβασή σας στον οργανισμό αφαιρέθηκε.",
  "{{organization}} was deleted.": "Ο οργανισμός {{organization}} διαγράφηκε.",
  "An organization you were using was deleted.":
    "Ένας οργανισμός που χρησιμοποιούσατε διαγράφηκε.",
  "New invitation": "Νέα πρόσκληση",
  "You have been invited to join {{organization}}.":
    "Έχετε προσκληθεί να συμμετάσχετε στον οργανισμό {{organization}}.",
  "You received a new organization invitation.":
    "Λάβατε νέα πρόσκληση οργανισμού.",
  "Invitation cancelled": "Η πρόσκληση ακυρώθηκε",
  "An invitation for {{organization}} was cancelled.":
    "Μια πρόσκληση για τον οργανισμό {{organization}} ακυρώθηκε.",
  "An organization invitation was cancelled.":
    "Μια πρόσκληση οργανισμού ακυρώθηκε.",
  "Your invitation to {{organization}} was accepted.":
    "Η πρόσκλησή σας προς τον οργανισμό {{organization}} έγινε αποδεκτή.",
  "An invitation was accepted.": "Μια πρόσκληση έγινε αποδεκτή.",
  "Invitation declined": "Η πρόσκληση απορρίφθηκε",
  "Your invitation to {{organization}} was declined.":
    "Η πρόσκλησή σας προς τον οργανισμό {{organization}} απορρίφθηκε.",
  "An invitation was declined.": "Μια πρόσκληση απορρίφθηκε.",
  "Session ended": "Η συνεδρία έληξε",
  "This session was revoked. Please sign in again.":
    "Αυτή η συνεδρία ανακλήθηκε. Παρακαλώ συνδεθείτε ξανά.",
  "Your organization access is now active.":
    "Η πρόσβασή σας στον οργανισμό είναι πλέον ενεργή.",
  "The invitation has been removed from your list.":
    "Η πρόσκληση αφαιρέθηκε από τη λίστα σας.",
  "Pending organization invitations": "Εκκρεμείς προσκλήσεις οργανισμών",
  "Invited by": "Πρόσκληση από",
  Sent: "Στάλθηκε",
  Expires: "Λήγει",
  Slug: "Slug",
  "Accept invitation": "Αποδοχή πρόσκλησης",
  "Decline invitation": "Απόρριψη πρόσκλησης",
  "Skip for now": "Παράλειψη προς το παρόν",
  "Create your organization to unlock this area":
    "Δημιουργήστε τον οργανισμό σας για να ξεκλειδώσετε αυτήν την ενότητα",
  "You are still signed in. Create an organization first to load business data, tables and workflows.":
    "Παραμένετε συνδεδεμένοι. Δημιουργήστε πρώτα έναν οργανισμό για να φορτωθούν επιχειρηματικά δεδομένα, πίνακες και ροές εργασίας.",
  "Create organization": "Δημιουργία οργανισμού",
  "No organization yet": "Δεν υπάρχει οργανισμός ακόμη",
  "Failed to switch organization": "Αποτυχία αλλαγής οργανισμού",
  "Active organization": "Ενεργός οργανισμός",
  "You can keep browsing the app shell, but you need an organization before business data can load.":
    "Μπορείτε να συνεχίσετε να περιηγείστε στο κέλυφος της εφαρμογής, αλλά χρειάζεστε οργανισμό πριν φορτωθούν τα επιχειρηματικά δεδομένα.",
  "Switch organization": "Αλλαγή οργανισμού",
  "Create new organization": "Δημιουργία νέου οργανισμού",
  "You stay logged in even without an organization.":
    "Παραμένετε συνδεδεμένοι ακόμη και χωρίς οργανισμό.",
  "Passwords match": "Οι κωδικοί ταιριάζουν",
  "Unable to load this section": "Δεν ήταν δυνατή η φόρτωση αυτής της ενότητας",
  "A connection issue prevented the page from loading. This is usually temporary.":
    "Ένα πρόβλημα σύνδεσης εμπόδισε τη φόρτωση της σελίδας. Αυτό είναι συνήθως προσωρινό.",
  "Connection lost": "Η σύνδεση χάθηκε",
  "You can refresh now to try reconnecting, or continue in offline mode using local data.":
    "Μπορείτε να κάνετε ανανέωση τώρα για να δοκιμάσετε επανασύνδεση ή να συνεχίσετε σε λειτουργία εκτός σύνδεσης με τοπικά δεδομένα.",
  "Business changes cannot be saved while offline. Reconnect before creating, editing, or deleting records.":
    "Οι επαγγελματικές αλλαγές δεν μπορούν να αποθηκευτούν εκτός σύνδεσης. Επανασυνδεθείτε πριν δημιουργήσετε, επεξεργαστείτε ή διαγράψετε εγγραφές.",
  "Cached data may be stale and will refresh automatically when the connection returns.":
    "Τα αποθηκευμένα δεδομένα μπορεί να μην είναι ενημερωμένα και θα ανανεωθούν αυτόματα όταν επανέλθει η σύνδεση.",
  "Go offline": "Συνέχεια εκτός σύνδεσης",
  "Update required": "Απαιτείται ενημέρωση",
  "A new version of LM Korvin is available. Refresh now to continue with the latest version.":
    "Μια νέα έκδοση του LM Korvin είναι διαθέσιμη. Κάντε ανανέωση τώρα για να συνεχίσετε με την πιο πρόσφατη έκδοση.",
  "Current version": "Τρέχουσα έκδοση",
  "Available version": "Διαθέσιμη έκδοση",
  "Refresh now": "Ανανέωση τώρα",
  "Refreshing...": "Γίνεται ανανέωση...",
  "App version": "Έκδοση εφαρμογής",
  Command: "Εντολή",
  "Command dialog": "Παράθυρο εντολής",
  "No data available.": "Δεν υπάρχουν διαθέσιμα δεδομένα.",
  "Open user menu": "Άνοιγμα μενού χρήστη",
  "Rounded corners": "Στρογγυλεμένες γωνίες",
  "Sharp corners": "Αιχμηρές γωνίες",
  "No bills yet": "Δεν υπάρχουν ακόμη λογαριασμοί",
  "Add your first bill to start tracking payables, due dates and balances.":
    "Προσθέστε τον πρώτο σας λογαριασμό για να αρχίσετε να παρακολουθείτε υποχρεώσεις, ημερομηνίες λήξης και υπόλοιπα.",
  "No bills match your search":
    "Κανένας λογαριασμός δεν ταιριάζει με την αναζήτησή σας",
  "Try adjusting your search to find what you need.":
    "Δοκιμάστε να προσαρμόσετε την αναζήτησή σας για να βρείτε αυτό που χρειάζεστε.",
  "Bill removed": "Η εγγραφή αφαιρέθηκε",
  "The entry has been removed from Core successfully.":
    "Η εγγραφή αφαιρέθηκε επιτυχώς από τα Βασικά.",
  "This entry will be deleted if it is still a draft. Otherwise it will be cancelled and removed from Core.":
    "Αυτή η εγγραφή θα διαγραφεί αν είναι ακόμη πρόχειρη. Διαφορετικά θα ακυρωθεί και θα αφαιρεθεί από τα Βασικά.",
  "Amount is managed from Suppliers & Orders for item-based orders.":
    "Το ποσό διαχειρίζεται από τους Προμηθευτές και τις Παραγγελίες για εγγραφές με είδη.",
  "Purchase order saved successfully":
    "Η παραγγελία αγοράς αποθηκεύτηκε επιτυχώς",
  "Add your first supplier to connect bills, contact details and payment history.":
    "Προσθέστε τον πρώτο σας προμηθευτή για να συνδέσετε λογαριασμούς, στοιχεία επικοινωνίας και ιστορικό πληρωμών.",
  "Cannot delete supplier with open purchase orders":
    "Δεν είναι δυνατή η διαγραφή προμηθευτή με ανοιχτές παραγγελίες αγοράς",
  "Cannot delete supplier with linked inventory items":
    "Δεν είναι δυνατή η διαγραφή προμηθευτή με συνδεδεμένα είδη αποθήκης",
  "No suppliers match your search":
    "Κανένας προμηθευτής δεν ταιριάζει με την αναζήτησή σας",
  Reservation: "Κράτηση",
  Listing: "Καταχώριση",
  "No bookings yet": "Δεν υπάρχουν ακόμη κρατήσεις",
  "Add your first booking to start tracking guest stays and revenue.":
    "Προσθέστε την πρώτη σας κράτηση για να αρχίσετε να παρακολουθείτε διαμονές και έσοδα.",
  "No bookings match your search":
    "Καμία κράτηση δεν ταιριάζει με την αναζήτησή σας",
  "Add your first customer to start building purchase history and reporting.":
    "Προσθέστε τον πρώτο σας πελάτη για να αρχίσετε να χτίζετε ιστορικό αγορών και αναφορές.",
  "Try adjusting your search or filters to find what you need.":
    "Δοκιμάστε να προσαρμόσετε την αναζήτηση ή τα φίλτρα σας για να βρείτε αυτό που χρειάζεστε.",
  "Couldn't submit request": "Δεν ήταν δυνατή η υποβολή του αιτήματος",
  "Please add a title before submitting.":
    "Παρακαλώ προσθέστε έναν τίτλο πριν από την υποβολή.",
  "Feature request submitted": "Το αίτημα δυνατότητας υποβλήθηκε",
  "Thanks for sharing your idea.":
    "Ευχαριστούμε που μοιραστήκατε την ιδέα σας.",
  "Failed to submit feature request": "Αποτυχία υποβολής αιτήματος δυνατότητας",
  "Feature Request": "Αίτημα Δυνατότητας",
  Title: "Τίτλος",
  "Brief summary of your idea": "Σύντομη περίληψη της ιδέας σας",
  "Describe the feature in detail...": "Περιγράψτε τη δυνατότητα αναλυτικά...",
  Priority: "Προτεραιότητα",
  Low: "Χαμηλή",
  Medium: "Μεσαία",
  High: "Υψηλή",
  Submit: "Υποβολή",
  "Couldn't submit report": "Δεν ήταν δυνατή η υποβολή της αναφοράς",
  "Bug report submitted": "Η αναφορά σφάλματος υποβλήθηκε",
  "Thanks for reporting the issue.": "Ευχαριστούμε που αναφέρατε το πρόβλημα.",
  "Failed to submit bug report": "Αποτυχία υποβολής αναφοράς σφάλματος",
  "Bug Report": "Αναφορά Σφάλματος",
  "Brief summary of the issue": "Σύντομη περίληψη του προβλήματος",
  "Steps to reproduce, expected vs actual behavior...":
    "Βήματα αναπαραγωγής, αναμενόμενη και πραγματική συμπεριφορά...",
  Severity: "Σοβαρότητα",
  Critical: "Κρίσιμη",
  "Add categories to organize your inventory items and keep product lists easy to scan.":
    "Προσθέστε κατηγορίες για να οργανώσετε τα είδη αποθήκης και να κρατήσετε τις λίστες προϊόντων ευανάγνωστες.",
  "Edit category": "Επεξεργασία κατηγορίας",
  "Add your first inventory item to start tracking stock levels.":
    "Προσθέστε το πρώτο σας είδος αποθήκης για να αρχίσετε να παρακολουθείτε τα επίπεδα stock.",
  "No inventory items match your filters":
    "Κανένα είδος αποθήκης δεν ταιριάζει με τα φίλτρα σας",
  "No stock movements yet": "Δεν υπάρχουν ακόμη κινήσεις αποθέματος",
  "Inventory changes will appear here as items are received, sold or adjusted.":
    "Οι αλλαγές αποθέματος θα εμφανίζονται εδώ καθώς τα είδη παραλαμβάνονται, πωλούνται ή προσαρμόζονται.",
  "No stock movements match your filters":
    "Καμία κίνηση αποθέματος δεν ταιριάζει με τα φίλτρα σας",
  Resources: "Πόροι",
  Soon: "Σύντομα",
  Privacy: "Απόρρητο",
  Terms: "Όροι",
  Beta: "Beta",
  "Create your first purchase order to track incoming stock and supplier commitments.":
    "Δημιουργήστε την πρώτη σας παραγγελία αγοράς για να παρακολουθείτε εισερχόμενο stock και δεσμεύσεις προμηθευτών.",
  "No purchase orders match your filters":
    "Καμία παραγγελία αγοράς δεν ταιριάζει με τα φίλτρα σας",
  "Loading sales...": "Φόρτωση πωλήσεων...",
  "No sales records yet": "Δεν υπάρχουν ακόμη εγγραφές πωλήσεων",
  "Add your first sales entry to start tracking daily totals and cash reconciliation.":
    "Προσθέστε την πρώτη σας εγγραφή πώλησης για να αρχίσετε να παρακολουθείτε ημερήσια σύνολα και συμφωνία ταμείου.",
  "No sales records match your search":
    "Καμία εγγραφή πώλησης δεν ταιριάζει με την αναζήτησή σας",
  Greek: "Ελληνικά",
  English: "Αγγλικά",
  "Greek (Ελληνικά)": "Ελληνικά (Greek)",
  "LM Korvin logo": "Λογότυπο LM Korvin",
  "Supplier details": "Στοιχεία προμηθευτή",
  "Add your first supplier to start tracking sourcing, pricing and performance.":
    "Προσθέστε τον πρώτο σας προμηθευτή για να αρχίσετε να παρακολουθείτε προμήθειες, τιμολόγηση και απόδοση.",
  "No suppliers match your filters":
    "Κανένας προμηθευτής δεν ταιριάζει με τα φίλτρα σας",
  "Create your organization first to start recording suppliers, sales and bills.":
    "Δημιουργήστε πρώτα τον οργανισμό σας για να αρχίσετε να καταγράφετε προμηθευτές, πωλήσεις και λογαριασμούς.",
  "Add your first supplier to start managing bills and payment history.":
    "Προσθέστε τον πρώτο σας προμηθευτή για να αρχίσετε να διαχειρίζεστε λογαριασμούς και ιστορικό πληρωμών.",
  "Record your first daily sale to start tracking revenue and register variance.":
    "Καταγράψτε την πρώτη σας ημερήσια πώληση για να αρχίσετε να παρακολουθείτε έσοδα και απόκλιση ταμείου.",
  "Add your first bill to start tracking supplier payables and due dates.":
    "Προσθέστε τον πρώτο σας λογαριασμό για να αρχίσετε να παρακολουθείτε οφειλές προμηθευτών και ημερομηνίες λήξης.",
  "1M": "1Μ",
  "3M": "3Μ",
  "6M": "6Μ",
  "12M": "12Μ",
  "7D": "7Η",
  "30D": "30Η",
  "1Y": "1Ε",
  All: "Όλα",
  "Search locations...": "Αναζήτηση τοποθεσιών...",
  Ranges: "Εύρη",
  "Amount ranges": "Εύρη ποσών",
  Reset: "Επαναφορά",
  filter: "φίλτρο",
  filters: "φίλτρα",
  "This step expired. Please start again.":
    "Αυτό το βήμα έληξε. Παρακαλώ ξεκινήστε ξανά.",
  "Failed to send code": "Αποτυχία αποστολής κωδικού",
  "Sign-in is taking too long. Please try again.":
    "Η σύνδεση καθυστερεί υπερβολικά. Παρακαλώ δοκιμάστε ξανά.",
  "Refreshing your session is taking too long. Please try again.":
    "Η ανανέωση της συνεδρίας σας καθυστερεί υπερβολικά. Παρακαλώ δοκιμάστε ξανά.",
  "Loading your account is taking too long. Please try again.":
    "Η φόρτωση του λογαριασμού σας καθυστερεί υπερβολικά. Παρακαλώ δοκιμάστε ξανά.",
  "Passkey sign-in is taking too long. Please try again.":
    "Η σύνδεση με passkey καθυστερεί υπερβολικά. Παρακαλώ δοκιμάστε ξανά.",
  "Sending the verification code is taking too long. Please try again.":
    "Η αποστολή του κωδικού επαλήθευσης καθυστερεί υπερβολικά. Παρακαλώ δοκιμάστε ξανά.",
  "Signing in with the verification code is taking too long. Please try again.":
    "Η σύνδεση με τον κωδικό επαλήθευσης καθυστερεί υπερβολικά. Παρακαλώ δοκιμάστε ξανά.",
  "Resending the verification code is taking too long. Please try again.":
    "Η επαναποστολή του κωδικού επαλήθευσης καθυστερεί υπερβολικά. Παρακαλώ δοκιμάστε ξανά.",
  "Checking password reset availability is taking too long. Please try again.":
    "Ο έλεγχος διαθεσιμότητας επαναφοράς κωδικού καθυστερεί υπερβολικά. Παρακαλώ δοκιμάστε ξανά.",
  "Sending the reset code is taking too long. Please try again.":
    "Η αποστολή του κωδικού επαναφοράς καθυστερεί υπερβολικά. Παρακαλώ δοκιμάστε ξανά.",
  "Verifying the reset code is taking too long. Please try again.":
    "Η επαλήθευση του κωδικού επαναφοράς καθυστερεί υπερβολικά. Παρακαλώ δοκιμάστε ξανά.",
  "Resending the reset code is taking too long. Please try again.":
    "Η επαναποστολή του κωδικού επαναφοράς καθυστερεί υπερβολικά. Παρακαλώ δοκιμάστε ξανά.",
  "Resetting your password is taking too long. Please try again.":
    "Η επαναφορά του κωδικού σας καθυστερεί υπερβολικά. Παρακαλώ δοκιμάστε ξανά.",
  "Sign-up is taking too long. Please try again.":
    "Η εγγραφή καθυστερεί υπερβολικά. Παρακαλώ δοκιμάστε ξανά.",
  "Finalizing your session is taking too long. Please try again.":
    "Η ολοκλήρωση της συνεδρίας σας καθυστερεί υπερβολικά. Παρακαλώ δοκιμάστε ξανά.",
  "Google Gmail API": "Google Gmail API",
  "Airbnb & Booking.com": "Airbnb & Booking.com",
  Sector: "Τομέας",
  "No templates available right now":
    "Δεν υπάρχουν διαθέσιμα πρότυπα αυτή τη στιγμή",
  "Your catalog is empty": "Ο κατάλογός σας είναι κενός",
  "No catalog entries match your filters":
    "Καμία καταχώριση καταλόγου δεν ταιριάζει με τα φίλτρα σας",
  templates: "πρότυπα",
  "catalog entries": "καταχωρίσεις καταλόγου",
  "Order book": "Βιβλίο παραγγελιών",
  "Expense ledger": "Καθολικό εξόδων",
  Display: "Εμφάνιση",
  "Topic library": "Βιβλιοθήκη θεμάτων",
  "Working hours": "Ωράριο εργασίας",
  "Booking page setup": "Ρύθμιση σελίδας κρατήσεων",
  "Stock list": "Λίστα αποθέματος",
  "Category tree": "Δέντρο κατηγοριών",
  "Movement log": "Ημερολόγιο κινήσεων",
  Fleet: "Στόλος",
  "Workshop jobs": "Εργασίες συνεργείου",
  "Service bookings": "Ραντεβού service",
  "Issued documents": "Εκδοθέντα παραστατικά",
  "Owner records": "Μητρώο ιδιοκτητών",
  "Client book": "Βιβλίο πελατών",
  "Team roster": "Κατάσταση προσωπικού",
  "Quote log": "Ημερολόγιο προσφορών",
  "Sales ledger": "Καθολικό πωλήσεων",
  "Reservation book": "Βιβλίο κρατήσεων",
  "Closing log": "Ημερολόγιο κλεισίματος",
  Period: "Περίοδος",
  "Inventory only": "Μόνο απόθεμα",
  "Everyone you buy from, with contact, tax and payment details in one place.":
    "Όλοι όσοι σας προμηθεύουν, με στοιχεία επικοινωνίας, ΑΦΜ και πληρωμών σε ένα σημείο.",
  "Every purchase order from draft to received, with totals and receiving progress.":
    "Κάθε παραγγελία αγοράς από πρόχειρη έως παραληφθείσα, με σύνολα και πρόοδο παραλαβής.",
  "Supplier bills and recurring charges, with payment status and balances.":
    "Λογαριασμοί προμηθευτών και πάγιες χρεώσεις, με κατάσταση πληρωμής και υπόλοιπα.",
  "Signup failed. Please refresh the page and try again.":
    "Η εγγραφή απέτυχε. Παρακαλώ ανανεώστε τη σελίδα και δοκιμάστε ξανά.",
  "Create your organization first to unlock bookings and platform integrations.":
    "Δημιουργήστε πρώτα τον οργανισμό σας για να ξεκλειδώσετε κρατήσεις και ενσωματώσεις πλατφορμών.",
  "Collapse Booking.com Integration": "Σύμπτυξη ενσωμάτωσης Booking.com",
  "Expand Booking.com Integration": "Ανάπτυξη ενσωμάτωσης Booking.com",
  "Collapse Airbnb Integration": "Σύμπτυξη ενσωμάτωσης Airbnb",
  "Expand Airbnb Integration": "Ανάπτυξη ενσωμάτωσης Airbnb",
  "Loading bookings": "Φόρτωση κρατήσεων",
  "Booking records are being prepared.":
    "Προετοιμάζονται οι εγγραφές κρατήσεων.",
  "Create your organization first to start building customer records and sales history.":
    "Δημιουργήστε πρώτα τον οργανισμό σας για να αρχίσετε να δημιουργείτε αρχεία πελατών και ιστορικό πωλήσεων.",
  "Time Period": "Χρονική Περίοδος",
  "No customer sales yet": "Δεν υπάρχουν ακόμη πωλήσεις πελατών",
  "Record your first customer sale to unlock transaction history and reporting.":
    "Καταγράψτε την πρώτη σας πώληση πελάτη για να ξεκλειδώσετε ιστορικό συναλλαγών και αναφορές.",
  "Failed to cancel invitation": "Αποτυχία ακύρωσης πρόσκλησης",
  "Failed to save settings": "Αποτυχία αποθήκευσης ρυθμίσεων",
  "name@example.com": "name@example.com",
  "Pending Invitations": "Εκκρεμείς Προσκλήσεις",
  "Track open invitations and cancel them if needed":
    "Παρακολουθήστε ανοιχτές προσκλήσεις και ακυρώστε τες αν χρειάζεται",
  "No pending invitations": "Δεν υπάρχουν εκκρεμείς προσκλήσεις",
  Inviter: "Προσκαλών",
  "Cancel invitation": "Ακύρωση πρόσκλησης",

  // Calendar operation
  Calendar: "Ημερολόγιο",
  "Plan and review operational dates across every module":
    "Προγραμματίστε και ελέγξτε ημερομηνίες λειτουργιών σε κάθε ενότητα",
  "Plan and review operational dates across every module.":
    "Προγραμματίστε και ελέγξτε ημερομηνίες λειτουργιών σε κάθε ενότητα.",
  "Operations schedule": "Πρόγραμμα λειτουργιών",
  "Visible Events": "Ορατά Γεγονότα",
  "All Events": "Όλα τα Γεγονότα",
  "Upcoming Events": "Επερχόμενα Γεγονότα",
  "Selected Calendars": "Επιλεγμένα Ημερολόγια",
  "Search events": "Αναζήτηση γεγονότων",
  "Calendar filters": "Φίλτρα ημερολογίου",
  "Calendar views": "Προβολές ημερολογίου",
  "Show all calendars": "Εμφάνιση όλων των ημερολογίων",
  "New Calendar": "Νέο Ημερολόγιο",
  "Calendar name": "Όνομα ημερολογίου",
  "Calendar color": "Χρώμα ημερολογίου",
  "Calendar name is required": "Το όνομα ημερολογίου είναι υποχρεωτικό",
  "Search events and choose the calendars shown above.":
    "Αναζητήστε γεγονότα και επιλέξτε τα ημερολόγια που εμφανίζονται παραπάνω.",
  Calendars: "Ημερολόγια",
  events: "γεγονότα",
  "Select All": "Επιλογή όλων",
  Clear: "Καθαρισμός",
  "Selected only": "Μόνο επιλεγμένα",
  Previous: "Προηγούμενο",
  Today: "Σήμερα",
  Next: "Επόμενο",
  Month: "Μήνας",
  Week: "Εβδομάδα",
  Day: "Ημέρα",
  Agenda: "Ατζέντα",
  "Day Timeline": "Χρονογραμμή ημέρας",
  "Week Timeline": "Χρονογραμμή εβδομάδας",
  "Month Timeline": "Χρονογραμμή μήνα",
  "No events match the current calendar selection.":
    "Κανένα γεγονός δεν ταιριάζει με την τρέχουσα επιλογή ημερολογίων.",
  "Add Event": "Προσθήκη Γεγονότος",
  "Edit Event": "Επεξεργασία Γεγονότος",
  "Create a standalone calendar event.":
    "Δημιουργήστε ένα ανεξάρτητο γεγονός ημερολογίου.",
  "Create a calendar event or repeating series.":
    "Δημιουργήστε ένα γεγονός ημερολογίου ή επαναλαμβανόμενη σειρά.",
  "Event title": "Τίτλος γεγονότος",
  Color: "Χρώμα",
  "All-day event": "Ολοήμερο γεγονός",
  Repeats: "Επαναλαμβάνεται",
  "Does not repeat": "Δεν επαναλαμβάνεται",
  Daily: "Ημερήσια",
  Weekly: "Εβδομαδιαία",
  Monthly: "Μηνιαία",
  Yearly: "Ετήσια",
  "Repeat every": "Επανάληψη κάθε",
  Ends: "Λήγει",
  Never: "Ποτέ",
  "On date": "Σε ημερομηνία",
  "After occurrences": "Μετά από εμφανίσεις",
  "Repeat until": "Επανάληψη έως",
  Occurrences: "Εμφανίσεις",
  Repeating: "Επαναλαμβανόμενο",
  "Event details": "Λεπτομέρειες γεγονότος",
  "Save Event": "Αποθήκευση Γεγονότος",
  "Event updated": "Το γεγονός ενημερώθηκε",
  "Event created": "Το γεγονός δημιουργήθηκε",
  "Event deleted": "Το γεγονός διαγράφηκε",
  "Failed to save event. Please try again.":
    "Αποτυχία αποθήκευσης γεγονότος. Παρακαλώ δοκιμάστε ξανά.",
  "Failed to delete event. Please try again.":
    "Αποτυχία διαγραφής γεγονότος. Παρακαλώ δοκιμάστε ξανά.",
  "Export Calendar": "Εξαγωγή Ημερολογίου",
  "Choose calendars to export.": "Επιλέξτε ημερολόγια για εξαγωγή.",
  "Separate files": "Ξεχωριστά αρχεία",
  "Select at least one calendar": "Επιλέξτε τουλάχιστον ένα ημερολόγιο",
  "Calendar export ready": "Η εξαγωγή ημερολογίου είναι έτοιμη",
  "Open Source": "Άνοιγμα Πηγής",
  Record: "Εγγραφή",
  "All-day": "Ολοήμερο",
  Timed: "Με ώρα",
  "Start date is required": "Η ημερομηνία έναρξης είναι υποχρεωτική",
  "Title is required": "Ο τίτλος είναι υποχρεωτικός",
  "Repeat end date is required":
    "Η ημερομηνία λήξης επανάληψης είναι υποχρεωτική",
  "Edit repeating events from the event dialog.":
    "Επεξεργαστείτε τα επαναλαμβανόμενα γεγονότα από το παράθυρο γεγονότος.",
  "Create your organization first to use the operations calendar.":
    "Δημιουργήστε πρώτα τον οργανισμό σας για να χρησιμοποιήσετε το ημερολόγιο λειτουργιών.",
  "Custom Events": "Προσαρμοσμένα Γεγονότα",

  // I18n audit additions - dictionary drift
  "Customer Database": "Βάση Δεδομένων Πελατών",
  "Centralized customer information management":
    "Κεντρικοποιημένη διαχείριση πληροφοριών πελατών",
  "Customer profiles with contact details":
    "Προφίλ πελατών με στοιχεία επικοινωνίας",
  "Purchase history tracking": "Παρακολούθηση ιστορικού αγορών",
  "Customer segmentation": "Τμηματοποίηση πελατών",
  "Notes and preferences": "Σημειώσεις και προτιμήσεις",

  // Toast notification descriptions and unified titles
  "Your updates have been saved.": "Οι αλλαγές σας αποθηκεύτηκαν.",
  "The item has been removed.": "Το στοιχείο αφαιρέθηκε.",
  "The invoice has been created successfully.":
    "Το παραστατικό δημιουργήθηκε επιτυχώς.",
  "The invoice language has been updated.":
    "Η γλώσσα του παραστατικού ενημερώθηκε.",
  "The invoice has been removed.": "Το παραστατικό αφαιρέθηκε.",
  "The event has been added to your calendar.":
    "Το γεγονός προστέθηκε στο ημερολόγιό σας.",
  "The event has been updated.": "Το γεγονός ενημερώθηκε.",
  "The event has been removed from your calendar.":
    "Το γεγονός αφαιρέθηκε από το ημερολόγιό σας.",
  "Your calendar export is ready to download.":
    "Η εξαγωγή του ημερολογίου σας είναι έτοιμη για λήψη.",
  "The appointment is now a repair order.":
    "Το ραντεβού είναι πλέον εντολή επισκευής.",
  "Couldn't save event": "Αδυναμία αποθήκευσης γεγονότος",
  "Couldn't delete event": "Αδυναμία διαγραφής γεγονότος",
  "Couldn't update event": "Αδυναμία ενημέρωσης γεγονότος",
  "Couldn't export": "Αδυναμία εξαγωγής",
  "Title is required.": "Ο τίτλος είναι υποχρεωτικός.",
  "Start date is required.": "Η ημερομηνία έναρξης είναι υποχρεωτική.",
  "Calendar name is required.": "Το όνομα ημερολογίου είναι υποχρεωτικό.",
  "Repeat end date is required.":
    "Η ημερομηνία λήξης επανάληψης είναι υποχρεωτική.",
  "Select at least one calendar to export.":
    "Επιλέξτε τουλάχιστον ένα ημερολόγιο για εξαγωγή.",
  // ── Reports (report builder) — only keys not already translated above ──────
  Reports: "Αναφορές",
  "Build charts and export from your business data":
    "Δημιουργήστε γραφήματα και εξαγωγές από τα δεδομένα της επιχείρησής σας",
  "New report": "Νέα αναφορά",
  "Saved reports": "Αποθηκευμένες αναφορές",
  "No saved reports yet": "Δεν υπάρχουν ακόμη αποθηκευμένες αναφορές",
  "Save report": "Αποθήκευση αναφοράς",
  "Update report": "Ενημέρωση αναφοράς",
  "Report name": "Όνομα αναφοράς",
  "Name your report": "Ονομάστε την αναφορά σας",
  "Delete report": "Διαγραφή αναφοράς",
  "Report saved": "Η αναφορά αποθηκεύτηκε",
  "Report deleted": "Η αναφορά διαγράφηκε",
  "Couldn't save the report": "Δεν ήταν δυνατή η αποθήκευση της αναφοράς",
  "Couldn't delete the report": "Δεν ήταν δυνατή η διαγραφή της αναφοράς",
  "Data source": "Πηγή δεδομένων",
  Measure: "Μέτρηση",
  Aggregation: "Συνάθροιση",
  "Group by": "Ομαδοποίηση κατά",
  "Chart type": "Τύπος γραφήματος",
  "Add filter": "Προσθήκη φίλτρου",
  "Date range": "Εύρος ημερομηνιών",
  From: "Από",
  To: "Έως",
  Sum: "Άθροισμα",
  Minimum: "Ελάχιστο",
  Maximum: "Μέγιστο",
  Count: "Πλήθος",
  "Number of records": "Πλήθος εγγραφών",
  Bar: "Ράβδοι",
  Area: "Περιοχή",
  Pie: "Πίτα",
  Table: "Πίνακας",
  "No data for this report": "Δεν υπάρχουν δεδομένα για αυτή την αναφορά",
  "Adjust the filters or date range and try again.":
    "Προσαρμόστε τα φίλτρα ή το εύρος ημερομηνιών και δοκιμάστε ξανά.",
  "Export PDF": "Εξαγωγή PDF",
  Group: "Ομάδα",
  Groups: "Ομάδες",
  Value: "Τιμή",
  Records: "Εγγραφές",
  // Report source labels
  "Purchase orders": "Παραγγελίες αγοράς",
  "Expenses (bills)": "Έξοδα (λογαριασμοί)",
  Invoices: "Παραστατικά",
  "Repair orders": "Εντολές επισκευής",
  Rentals: "Ενοικιάσεις",
  "Stock movements": "Κινήσεις αποθέματος",
  "Register closures": "Κλεισίματα ταμείου",
  // Report dimension labels
  "Payment status": "Κατάσταση πληρωμής",
  "Payment method": "Τρόπος πληρωμής",
  "Document type": "Τύπος παραστατικού",
  "Agreement status": "Κατάσταση συμφωνίας",
  "Movement type": "Τύπος κίνησης",
  "Reference type": "Τύπος αναφοράς",
  Quarter: "Τρίμηνο",
  // Report metric labels
  "Order total": "Σύνολο παραγγελίας",
  "Amount paid": "Ποσό που πληρώθηκε",
  "Sale total": "Σύνολο πώλησης",
  "Bill total": "Σύνολο λογαριασμού",
  "Gross total": "Μικτό σύνολο",
  "Net total": "Καθαρό σύνολο",
  "VAT total": "Σύνολο ΦΠΑ",
  "Rental total": "Σύνολο ενοικίασης",
  "Daily rate": "Ημερήσια χρέωση",
  "Unit cost": "Κόστος μονάδας",
  "Total sales": "Συνολικές πωλήσεις",
  "Cash sales": "Πωλήσεις μετρητών",
  "Card sales": "Πωλήσεις κάρτας",
  // Report builder v2 (collapsible filters, tabs, export dialog, presets)
  Report: "Αναφορά",
  "Filters & options": "Φίλτρα & επιλογές",
  "Report configuration": "Διαμόρφωση αναφοράς",
  "This week": "Αυτή η εβδομάδα",
  "This month": "Αυτός ο μήνας",
  "Last month": "Προηγούμενος μήνας",
  "This year": "Φέτος",
  Format: "Μορφή",
  "Export reports": "Εξαγωγή αναφορών",
  "Select reports to export": "Επιλέξτε αναφορές για εξαγωγή",
  "PDF document": "Έγγραφο PDF",
  "Print-ready report with chart and table":
    "Έτοιμη για εκτύπωση αναφορά με γράφημα και πίνακα",
  "CSV spreadsheet": "Υπολογιστικό φύλλο CSV",
  "Raw rows for a spreadsheet": "Ακατέργαστες γραμμές για υπολογιστικό φύλλο",
  "Only saved reports can be exported":
    "Μόνο αποθηκευμένες αναφορές μπορούν να εξαχθούν",
  "Save a report first to export it.":
    "Αποθηκεύστε πρώτα μια αναφορά για να την εξάγετε.",
  "Select at least one report to export.":
    "Επιλέξτε τουλάχιστον μία αναφορά για εξαγωγή.",
  "Nothing to export": "Τίποτα για εξαγωγή",
  "Exporting…": "Εξαγωγή…",
  Collapse: "Σύμπτυξη",
  Expand: "Ανάπτυξη",
  "Your report is available in the saved list.":
    "Η αναφορά σας είναι διαθέσιμη στη λίστα αποθηκευμένων.",
  "The saved report was removed.": "Η αποθηκευμένη αναφορά αφαιρέθηκε.",
} as const;

const greekAppointmentBookingTranslations = {
  "Appointment topics": "Θέματα ραντεβού",
  "Appointment topic": "Θέμα ραντεβού",
  "Available Appointment Topics": "Διαθέσιμα θέματα ραντεβού",
  "Appointment topic enabled": "Το θέμα ραντεβού ενεργοποιήθηκε",
  "Appointment topic disabled": "Το θέμα ραντεβού απενεργοποιήθηκε",
  "Enable appointment topic": "Ενεργοποίηση θέματος ραντεβού",
  "Disable appointment topic": "Απενεργοποίηση θέματος ραντεβού",
  "Not available for appointments": "Μη διαθέσιμο για ραντεβού",
  "Unable to update appointment topic":
    "Δεν ήταν δυνατή η ενημέρωση του θέματος ραντεβού",
  "This catalog item can now be assigned to staff and offered for appointments.":
    "Αυτό το είδος καταλόγου μπορεί πλέον να ανατεθεί σε προσωπικό και να προσφέρεται για ραντεβού.",
  "This catalog item is no longer available as an appointment topic.":
    "Αυτό το είδος καταλόγου δεν είναι πλέον διαθέσιμο ως θέμα ραντεβού.",
  "Choose which products and services can be used as appointment topics.":
    "Επιλέξτε ποια προϊόντα και υπηρεσίες μπορούν να χρησιμοποιηθούν ως θέματα ραντεβού.",
  "Use the business catalog as the shared topic list for staff schedules and public booking.":
    "Χρησιμοποιήστε τον κατάλογο της επιχείρησης ως κοινή λίστα θεμάτων για το προσωπικό και τις δημόσιες κρατήσεις.",
  "No appointment topics yet": "Δεν υπάρχουν ακόμη θέματα ραντεβού",
  "No appointment topics match your search":
    "Κανένα θέμα ραντεβού δεν ταιριάζει στην αναζήτησή σας",
  "Search appointment topics": "Αναζήτηση θεμάτων ραντεβού",
  "Showing {{current}} of {{total}} appointment topics":
    "Εμφάνιση {{current}} από {{total}} θέματα ραντεβού",
  "Bookable appointment topics": "Θέματα διαθέσιμα για κράτηση",
  "Appointment topics come from Products & Services. Set their default duration and public visibility here; staff overrides take precedence.":
    "Τα θέματα ραντεβού προέρχονται από τα Προϊόντα & Υπηρεσίες. Ορίστε εδώ την προεπιλεγμένη διάρκεια και τη δημόσια προβολή· οι ρυθμίσεις προσωπικού υπερισχύουν.",
  "Enable an active appointment topic first.":
    "Ενεργοποιήστε πρώτα ένα ενεργό θέμα ραντεβού.",
  "Staff appointment topics": "Θέματα ραντεβού προσωπικού",
  "Choose what each staff member can perform and override the catalog price or duration when their work differs from the default.":
    "Επιλέξτε τι μπορεί να εκτελεί κάθε μέλος του προσωπικού και αλλάξτε την τιμή ή τη διάρκεια όταν διαφέρουν από την προεπιλογή.",
  "Appointment topics saved": "Τα θέματα ραντεβού αποθηκεύτηκαν",
  "This staff member's topics, prices and durations now update public booking availability.":
    "Τα θέματα, οι τιμές και οι διάρκειες αυτού του μέλους ενημερώνουν πλέον τη διαθεσιμότητα δημόσιων κρατήσεων.",
  "Couldn't save appointment topics":
    "Δεν ήταν δυνατή η αποθήκευση των θεμάτων ραντεβού",
  "Save appointment topics": "Αποθήκευση θεμάτων ραντεβού",
  "Enable an appointment topic first.":
    "Ενεργοποιήστε πρώτα ένα θέμα ραντεβού.",
  "Staff price": "Τιμή προσωπικού",
  "Staff duration": "Διάρκεια προσωπικού",
  "{{count}} topics": "{{count}} θέματα",
  "Staff schedules": "Προγράμματα προσωπικού",
  "Set recurring working hours, breaks and personal schedule exceptions for each staff member.":
    "Ορίστε επαναλαμβανόμενες ώρες εργασίας, διαλείμματα και προσωπικές εξαιρέσεις για κάθε μέλος του προσωπικού.",
  "Staff closures": "Κλεισίματα προσωπικού",
  "Staff members": "Μέλη προσωπικού",
  "Block one or more staff members for a date span, a partial day or a recurring pattern.":
    "Δεσμεύστε ένα ή περισσότερα μέλη προσωπικού για ένα εύρος ημερομηνιών, μέρος ημέρας ή επαναλαμβανόμενο μοτίβο.",
  "Choose at least one staff member and a date range.":
    "Επιλέξτε τουλάχιστον ένα μέλος προσωπικού και ένα εύρος ημερομηνιών.",
  "Closure is incomplete": "Το κλείσιμο δεν είναι πλήρες",
  "Pick a date range": "Επιλέξτε εύρος ημερομηνιών",
  Recurrence: "Επανάληψη",
  "No recurrence": "Χωρίς επανάληψη",
  Weekly: "Εβδομαδιαία",
  Monthly: "Μηνιαία",
  "All day": "Όλη την ημέρα",
  "Optional closure label": "Προαιρετική περιγραφή κλεισίματος",
  "No staff closures configured.": "Δεν έχουν οριστεί κλεισίματα προσωπικού.",
  "Staff closures saved": "Τα κλεισίματα προσωπικού αποθηκεύτηκαν",
  "The selected staff schedules and public booking availability were updated.":
    "Τα επιλεγμένα προγράμματα προσωπικού και η διαθεσιμότητα δημόσιων κρατήσεων ενημερώθηκαν.",
  "Couldn't save staff closures":
    "Δεν ήταν δυνατή η αποθήκευση των κλεισιμάτων προσωπικού",
  "Save staff closures": "Αποθήκευση κλεισιμάτων προσωπικού",
  "Choose appointment topic": "Επιλέξτε θέμα ραντεβού",
  "Choose an appointment topic to begin.":
    "Επιλέξτε ένα θέμα ραντεβού για να ξεκινήσετε.",
  "Business identity": "Ταυτότητα επιχείρησης",
  "Business website": "Ιστοσελίδα επιχείρησης",
  "Booking page logo": "Λογότυπο σελίδας κρατήσεων",
  "The logo, website and visual identity customers see on the public booking page.":
    "Το λογότυπο, η ιστοσελίδα και η οπτική ταυτότητα που βλέπουν οι πελάτες στη δημόσια σελίδα κρατήσεων.",
  "Optional return link shown on the booking and booking-management pages.":
    "Προαιρετικός σύνδεσμος επιστροφής που εμφανίζεται στη σελίδα κράτησης και διαχείρισης ραντεβού.",
  "JPEG, PNG or WebP up to 400 KB. A transparent 512 × 256 image works best.":
    "JPEG, PNG ή WebP έως 400 KB. Ιδανικά 512 × 256 με διαφανές φόντο.",
  "No logo": "Χωρίς λογότυπο",
  "Upload logo": "Ανέβασμα λογοτύπου",
  "Change logo": "Αλλαγή λογοτύπου",
  "Remove logo": "Αφαίρεση λογοτύπου",
  "Couldn't upload logo": "Δεν ήταν δυνατή η μεταφόρτωση του λογοτύπου",
  "Use a JPEG, PNG or WebP image up to 400 KB.":
    "Χρησιμοποιήστε εικόνα JPEG, PNG ή WebP έως 400 KB.",
  "Logo upload failed.": "Η μεταφόρτωση του λογοτύπου απέτυχε.",
  "Appearance and color": "Εμφάνιση και χρώμα",
  "Choose the template, accent, layout and corner style of the public booking page.":
    "Επιλέξτε το πρότυπο, το χρώμα έμφασης, τη διάταξη και τις γωνίες της δημόσιας σελίδας κρατήσεων.",
  "Page template": "Πρότυπο σελίδας",
  "Three visual foundations for the same booking workflow.":
    "Τρεις οπτικές βάσεις για την ίδια ροή κράτησης.",
  Classic: "Κλασικό",
  Minimal: "Μίνιμαλ",
  Bold: "Έντονο",
  "Warm, editorial and familiar.": "Ζεστό, editorial και οικείο.",
  "Quiet, bright and highly focused.": "Ήσυχο, φωτεινό και απόλυτα εστιασμένο.",
  "Dark, direct and high contrast.": "Σκούρο, άμεσο και υψηλής αντίθεσης.",
  "Accent color": "Χρώμα έμφασης",
  "Accent color hex value": "Δεκαεξαδική τιμή χρώματος έμφασης",
  "Used for selections, buttons and progress emphasis.":
    "Χρησιμοποιείται σε επιλογές, κουμπιά και ένδειξη προόδου.",
  "Corner roundness": "Στρογγυλότητα γωνιών",
  "Controls the roundness of buttons, fields and cards.":
    "Ελέγχει τη στρογγυλότητα κουμπιών, πεδίων και καρτών.",
  Sharp: "Γωνίες",
  Small: "Μικρή",
  Large: "Μεγάλη",
  Round: "Κυκλική",
  Standard: "Κανονική",
  Compact: "Συμπαγής",
  "Locale and language": "Τοπικές ρυθμίσεις και γλώσσα",
  "Page languages": "Γλώσσες σελίδας",
  "Choose the languages customers can use. The first is the default.":
    "Επιλέξτε τις γλώσσες που μπορούν να χρησιμοποιούν οι πελάτες. Η πρώτη είναι η προεπιλεγμένη.",
  "Default language": "Προεπιλεγμένη γλώσσα",
  "The language customers see when they first open the page.":
    "Η γλώσσα που βλέπουν οι πελάτες όταν ανοίγουν για πρώτη φορά τη σελίδα.",
  Timezone: "Ζώνη ώρας",
  "Controls how public availability dates and times are interpreted.":
    "Καθορίζει πώς ερμηνεύονται οι ημερομηνίες και οι ώρες δημόσιας διαθεσιμότητας.",
  "Used for topic prices and the booking summary.":
    "Χρησιμοποιείται στις τιμές θεμάτων και στη σύνοψη κράτησης.",
  "Back to home": "Επιστροφή στην αρχική",
  "End time must be after start time":
    "Η ώρα λήξης πρέπει να είναι μετά την ώρα έναρξης",
  Clock: "Ρολόι",
  Allow: "Να επιτρέπεται",
  Avoid: "Να αποφεύγεται",
  minutes: "λεπτά",
} as const;

const translationTable: Record<Language, Record<string, string>> = {
  el: {
    ...(greekTranslations as Record<string, string>),
    ...(greekAuditTranslations as Record<string, string>),
    ...(greekAppointmentBookingTranslations as Record<string, string>),
  },
  en: {
    ...(englishTranslations as Record<string, string>),
    ...(englishAuditTranslations as Record<string, string>),
  },
};

// Store current language in sessionStorage (per-tab during active session)
// Falls back to localStorage for "remember me" functionality
const applyLanguageToDocument = (lang: Language): void => {
  if (typeof document === "undefined") {
    return;
  }

  document.documentElement.lang = lang;
  document.documentElement.setAttribute("data-language", lang);
};

let currentLanguage: Language = (() => {
  if (typeof window !== "undefined") {
    // First check sessionStorage (active session, per-tab)
    const sessionStored = sessionStorage.getItem("language") as Language | null;
    if (sessionStored && (sessionStored === "el" || sessionStored === "en")) {
      applyLanguageToDocument(sessionStored);
      return sessionStored;
    }
    // Then check localStorage (remember-me across sessions)
    const stored = localStorage.getItem("language") as Language | null;
    const resolved =
      stored && (stored === "el" || stored === "en") ? stored : "el";
    applyLanguageToDocument(resolved);
    return resolved;
  }
  return "el";
})();

export const getLanguage = (): Language => currentLanguage;

export const setLanguage = (lang: Language): void => {
  if (lang === currentLanguage) return;
  currentLanguage = lang;
  applyLanguageToDocument(lang);
  if (typeof window !== "undefined") {
    // Store in sessionStorage (per-tab)
    sessionStorage.setItem("language", lang);
    // Also store in localStorage for remember-me
    localStorage.setItem("language", lang);
    // Dispatch custom event to notify about language change
    window.dispatchEvent(new Event("languageChanged"));
  }
};

/**
 * Subscribe to language changes (the `languageChanged` window event). Returns an
 * unsubscribe fn — the contract `useSyncExternalStore` expects.
 */
export const subscribeLanguage = (onChange: () => void): (() => void) => {
  if (typeof window === "undefined") return () => {};
  window.addEventListener("languageChanged", onChange);
  return () => window.removeEventListener("languageChanged", onChange);
};

/**
 * Reactive language hook. Components that render translated text via `t()` but
 * are `memo`'d (e.g. the sidebar nav items) won't re-render on a language switch
 * because their props don't change — calling `useLanguage()` subscribes them to
 * language changes so they re-render immediately, no page refresh needed.
 */
export const useLanguage = (): Language =>
  useSyncExternalStore(subscribeLanguage, getLanguage, () => "el" as Language);

export const t = (key: string): string => {
  return translationTable[currentLanguage]?.[key] || key;
};
