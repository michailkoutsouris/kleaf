import { roundMoney } from "@/shared/tax-engine";

/**
 * Input sanitization utilities to prevent injection attacks and data corruption
 */

/**
 * Sanitize text input by removing HTML/script tags and limiting length
 */
export const sanitizeText = (
  input: string,
  maxLength: number = 255
): string => {
  if (!input) return "";

  // Trim whitespace
  let sanitized = input.trim();

  // Remove HTML/script tags
  sanitized = sanitized
    .replace(/<[^>]*>/g, "")
    .replace(/javascript:/gi, "")
    .replace(/on\w+\s*=/gi, "");

  // Limit length
  sanitized = sanitized.substring(0, maxLength);

  // Remove null bytes
  sanitized = sanitized.replace(/\0/g, "");

  return sanitized;
};

/**
 * Sanitize numeric input
 */
export const sanitizeNumber = (input: string | number): number => {
  const num = Number(input);
  if (isNaN(num)) return 0;
  return Number.isFinite(num) ? roundMoney(num) : num;
};

/**
 * Sanitize email input
 */
export const sanitizeEmail = (
  input: string,
  maxLength: number = 254
): string => {
  if (!input) return "";

  // Trim and convert to lowercase
  let sanitized = input.trim().toLowerCase();

  // Remove HTML/script tags
  sanitized = sanitized
    .replace(/<[^>]*>/g, "")
    .replace(/javascript:/gi, "")
    .replace(/on\w+\s*=/gi, "");

  // Limit length (RFC 5321 allows up to 254 characters)
  sanitized = sanitized.substring(0, maxLength);

  // Remove null bytes
  sanitized = sanitized.replace(/\0/g, "");

  return sanitized;
};

/**
 * Sanitize phone input (digits only)
 */
export const sanitizePhone = (input: string): string => {
  if (!input) return "";

  // Remove all non-digit characters
  const sanitized = input.replace(/\D/g, "");

  // Limit to reasonable phone number length (15 digits max)
  return sanitized.substring(0, 15);
};

/**
 * Sanitize date string (ISO format YYYY-MM-DD)
 */
export const sanitizeDate = (input: string): string => {
  if (!input) return "";

  // Ensure ISO date format
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input)) {
    return "";
  }

  return input;
};

/**
 * Sanitize Tax ID input - supports international formats
 * Removes spaces, dashes, dots, slashes and converts to uppercase
 * Handles: Greece (9 digits), EU VAT (CC prefix), USA (EIN), Australia (ABN), etc.
 */
export const sanitizeTaxId = (input: string): string => {
  if (!input) return "";

  // Remove common separators and convert to uppercase
  const sanitized = input
    .trim()
    .toUpperCase()
    .replace(/[\s./-]/g, ""); // Remove spaces, dashes, dots, slashes

  // Limit to 30 characters (supports longest international formats)
  return sanitized.substring(0, 30);
};

/**
 * Escape special characters for safe display
 */
export const escapeHtml = (input: string): string => {
  const map: { [key: string]: string } = {
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#039;",
  };

  return input.replace(/[&<>"']/g, (char) => map[char] || char);
};
