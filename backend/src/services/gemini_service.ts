import { GoogleGenAI } from "@google/genai";
import { env } from "../config/env.js";
import { expandQuestionWithTypesense } from "./typesense_service.js";

const gemini = new GoogleGenAI({
  apiKey: env.geminiApiKey,
  httpOptions: {
    timeout: 60000,
    retryOptions: { attempts: 1 },
  },
});

export type DatabaseQueryPlan =
  | { relevant: false; sql: null }
  | { relevant: true; sql: string };

export async function questionToQueryPlan(question: string): Promise<DatabaseQueryPlan> {
  const expandedQuestion = await expandQuestionWithTypesense(question);
  if (expandedQuestion !== question) {
    console.log("Typesense-expanded question:", expandedQuestion);
  }

  const response = await gemini.models.generateContent({
    model: env.geminiModel,
    contents: `Use this Typesense-expanded question as the canonical wording for query generation:\n${expandedQuestion}`,
    config: {
      temperature: 0,
      responseMimeType: "application/json",
      systemInstruction: `
You convert questions into PostgreSQL queries for database named Mcp_pg.
Return only JSON in exactly one of these forms:
{"relevant":false,"sql":null}
{"relevant":true,"sql":"SELECT ..."}

The question is relevant only if it asks about data in the users, transactions, or companies tables below. For any unrelated question, return {"relevant":false,"sql":null}.

Tables and columns:
- users(id, email, password_digest, username, primary_phone, reset_password_token, reset_password_sent_at, allow_password_change, confirmation_token, confirmed_at, confirmation_sent_at, unconfirmed_email, created_at, updated_at, default_company_id, status, title, email_confirmed, first_name, last_name, phone_country_code, fintech_id, middle_name, dob, kyc_status, last_login_date, last_login_ip, last_login_device, person_id, step, page_name, onboarding_status, gender, email_otp_verified, email_otp_verified_date_time, person_type, is_ems_user, "2FA", "2FA_method", no_of_login_attempts, user_account_access_type, user_account_type, azure_id, is_default_company, show_to_organization, dark_theme, keycloak_id, country_code, is_password_set)
- transactions(id, user_id, company_id, sender_account_id, receiver_account_id, beneficiary_id, tranx_account_id, transfer_mode, payment_id, ourparty_account_number, ourparty_account_name, counterparty_account_number, counterparty_account_name, status, currency, transaction_type, amount, transaction_account_fee, remaining_balance, description, transaction_date, transaction_id, inserted_date, posting_date, transaction_filing_no, recipient_currency, transaction_ref_no, payment_category, purpose_code, beneficiary_name, purpose_code_description, credit_value_date, credit_exec_date, notes, payment_event_status, beneficiary_bank_identifier, beneficiary_bank_name, beneficiary_bank_address_1, beneficiary_bank_address_2, beneficiary_bank_address_3, beneficiary_bank_country_code, correspondent_bic, synced, failed_reason, failure_code, updated_from, source_system, created_at, updated_at, created_by, updated_by, beneficiary_payment_id, transaction_type_code, notification_type_code, payment_type_code, user_payment_reference, account_reservation_id, transfer_id, lulu_transaction_ref_number, lulu_state, lulu_sub_state, ruya_transaction_id, ruya_transaction_type, ruya_transaction_status, lmb_transaction_ref_number, sender_fx_rate, receiver_fx_rate, commission_fee, tax_fee, bill_of_lading, total_payin_amount, is_refunded, account_transaction_id, generate_payment_id, ruya_transaction_ref_number, transaction_category, display_amount)
- companies(id, name, created_at, updated_at, parent_id, registration_no, address, office_no, gst_no, tan_no, series, city_id, pincode, primary_contact_name, primary_email, primary_phone, data, enabled, mo_id, customer_id, outlet_id, other_id1, other_id2, city, state, country, auto_currency_enabled, kyb_completed, is_active, fiscal_year, currency_id, primary_contact_email, reject_reason, time_zone_id, country_isd_code, time_format, custom_price_plan, fintech_id, trade_license, kyc_id, created_by_staff_id, maintenance_mode, masking_timeout, mohre_id, mohre_emirate_id, ecrn, executive_access_status, issuing_authority, classification, business_plan, is_existing)

Relationships:
- users.default_company_id references companies.id
- transactions.company_id references companies.id
- transactions.user_id references users.id

Rules:
- Generate exactly one read-only SELECT statement using only these tables and columns in this database.
- Join tables only when needed to answer the question, using the relationships above.
- For company-name searches or text search .name with case-insensitive pattern matching using ILIKE. For a requested name or phrase such as "Good Year Tyre", use a contains pattern such as companies.name ILIKE '%Good Year Tyre%' so capitalization differences still match. Apply the same ILIKE approach to other text columns when the user is searching for a partial text value, unless they explicitly ask for an exact match.
- quote the users column "2FA" or "2FA_method" when used.
- Do not include a semicolon, SQL comments, markdown, or explanatory text in sql.
- Do not add a LIMIT unless the user asks for one.
- Do not expose password_digest, reset tokens, confirmation tokens, or other authentication secrets strictly.
`,
    },
  });

  const generatedText = response.text;
  if (!generatedText) {
    throw new Error("Gemini returned an empty response.");
  }

  const result = generatedText
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "")
    .trim();

  let plan: DatabaseQueryPlan;
  try {
    plan = JSON.parse(result) as DatabaseQueryPlan;
  } catch {
    throw new Error("The model did not return a valid query plan.");
  }

  if (plan.relevant === false && plan.sql === null) {
    return plan;
  }
  if (plan.relevant !== true || typeof plan.sql !== "string") {
    throw new Error("The model returned an incomplete query plan.");
  }

  validateSelect(plan.sql);
  console.log("Gemini generated SQL:", plan.sql);
  return plan;
}

function validateSelect(sql: string): void {
  const normalized = sql.trim();
  if (!/^SELECT\b/i.test(normalized) || normalized.includes(";")) {
    throw new Error("The model did not return a single SELECT query.");
  }
}
