import bcrypt from "bcryptjs";
import { db } from "../config/database.js";
import { model } from "../models/user.js";
import { getWalletByUserId, storePaystackVirtualAccount } from "../models/wallet.js";
import { sendNotificationEmail } from "./email.js";
import paystackTools from "../utils/paystack.js";
import { formatPhoneNumber, requireNigerianMobile } from "../utils/phone.js";
import { paystackCustomerEmail } from "../utils/userEmail.js";

const SALT_ROUNDS = 10;

export type CheckoutWalletAccount = {
  bankName: string;
  accountName: string;
  accountNumber: string;
  balanceNaira: number;
  created: boolean;
};

type BuyerRow = { id: number; fname: string; lname: string | null; email: string | null; phone: string | null };

async function findBuyer(email: string, phone: string): Promise<BuyerRow | null> {
  const pool = await db();
  const { rows } = await pool.query<BuyerRow>(
    `SELECT id, fname, lname, email, phone
     FROM users
     WHERE LOWER(email) = LOWER($1) OR phone = $2
     ORDER BY CASE WHEN LOWER(email) = LOWER($1) THEN 0 ELSE 1 END
     LIMIT 1`,
    [email, phone],
  );
  return rows[0] ?? null;
}

function balanceNaira(row: { balance_kobo?: unknown } | null): number {
  const kobo = Number(row?.balance_kobo);
  return Number.isFinite(kobo) ? kobo / 100 : 0;
}

async function ensureWallet(user: BuyerRow): Promise<Omit<CheckoutWalletAccount, "created">> {
  const existing = await getWalletByUserId(user.id);
  if (existing?.account_number && existing.bank_name) {
    return {
      bankName: String(existing.bank_name),
      accountName: String(existing.account_name || `${user.fname} ${user.lname || ""}`.trim()),
      accountNumber: String(existing.account_number),
      balanceNaira: balanceNaira(existing),
    };
  }
  const created = await paystackTools.createDVAOnce({
    firstName: user.fname,
    lastName: user.lname?.trim() ? user.lname : user.fname.slice(0, 1),
    email: paystackCustomerEmail(user.email, user.phone),
    phone: `+234${formatPhoneNumber(user.phone) || user.phone}`,
  });
  await storePaystackVirtualAccount({
    userId: user.id,
    phone: user.phone || "",
    customerCode: created.customerCode,
    accountNumber: created.accountNumber,
    accountName: created.accountName,
    bankName: created.bankName,
  });
  return {
    bankName: created.bankName,
    accountName: created.accountName,
    accountNumber: created.accountNumber,
    balanceNaira: 0,
  };
}

/** Current wallet balance for the buyer identified by email or phone. */
export async function checkoutWalletBalance(email: string, phone: string): Promise<number> {
  const buyer = await findBuyer(email.trim().toLowerCase(), requireNigerianMobile(phone));
  if (!buyer) return 0;
  return balanceNaira(await getWalletByUserId(buyer.id));
}

/** Buyer id for the same email or phone used to open the checkout wallet. */
export async function checkoutBuyerId(email: string, phone: string): Promise<number> {
  const buyer = await findBuyer(email.trim().toLowerCase(), requireNigerianMobile(phone));
  if (!buyer) throw new Error("Account not found.");
  return buyer.id;
}

/** Find the buyer by email or phone, or create one with the phone number as the password. */
export async function checkoutWalletAccount(input: {
  fname: string;
  lname: string;
  email: string;
  phone: string;
}): Promise<CheckoutWalletAccount> {
  const fname = input.fname.trim();
  const lname = input.lname.trim();
  const email = input.email.trim().toLowerCase();
  const phone = requireNigerianMobile(input.phone);
  if (fname.length < 2 || lname.length < 2) {
    throw new Error("Enter your first and last name.");
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error("Enter a valid email address.");
  }

  const existing = await findBuyer(email, phone);
  if (existing) {
    const account = await ensureWallet(existing);
    return { ...account, created: false };
  }

  const hashedPassword = await bcrypt.hash(phone, SALT_ROUNDS);
  const inserted = await model.createUserDoc({
    role: "customer",
    fname,
    lname,
    email,
    phone,
    provider: "local",
    password: hashedPassword,
    src: "web",
    deviceId: "",
    deviceToken: "",
  });
  if (!inserted) {
    const raced = await findBuyer(email, phone);
    if (!raced) throw new Error("Could not create the account.");
    const account = await ensureWallet(raced);
    return { ...account, created: false };
  }
  const createdUser = await findBuyer(email, phone);
  if (!createdUser) throw new Error("Could not create the account.");
  const account = await ensureWallet(createdUser);
  await sendNotificationEmail(email, {
    fname,
    title: "Your DeeDyte account",
    message: `An account was created so you can pay for this order. Sign in with this email and the password ${phone}. Transfer the order total to the wallet account shown at checkout.`,
  }).catch((error: unknown) => {
    console.error(JSON.stringify({
      event: "checkout.credential_email_failed",
      error: error instanceof Error ? error.message : "email failed",
    }));
  });
  return { ...account, created: true };
}
