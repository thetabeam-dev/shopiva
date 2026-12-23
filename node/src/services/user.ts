import { model } from "../models/user.js";
import type { NewUserDocument, AuthData } from "../types/user.js";
import jwt from "jsonwebtoken";
import bcrypt from "bcryptjs";
import { db } from "../config/database.js";
import type { PoolClient } from "pg";
import { formatPhoneNumber, requireNigerianMobile } from "../utils/phone.js";
import { paystackCustomerEmail, storedUserEmail } from "../utils/userEmail.js";
import paystackTools from "../utils/paystack.js";
import { storePaystackVirtualAccount, updateWalletAddressByUserId } from "../models/wallet.js";
import { addUserDeviceToken } from "./userDeviceTokens.js";

const JWT_SECRET = process.env.JWT_SECRET || "your-secret-key";
const SALT_ROUNDS = 10;

type DeleteAccountPayload = {
    password?: string;
    oauthProvider?: "google" | "facebook" | "apple";
    oauthReauthenticated?: boolean;
    oauthReauthenticatedAt?: string;
    oauthReauthToken?: string;
};

const OAUTH_REAUTH_WINDOW_MS = 10 * 60 * 1000;

async function tableExists(client: PoolClient, tableName: string): Promise<boolean> {
    const { rows } = await client.query<{ exists: string | null }>(
        "SELECT to_regclass($1) AS exists",
        [`public.${tableName}`]
    );
    return rows[0]?.exists != null;
}

async function executeIfTableExists(
    client: PoolClient,
    tableName: string,
    sql: string,
    params: unknown[]
): Promise<void> {
    if (!(await tableExists(client, tableName))) {
        return;
    }
    await client.query(sql, params);
}

const FINISHED_ORDER_STATUSES = ["unpaid", "order_confirmed", "order_completed", "order_cancelled", "order_rejected"];
const FINISHED_RETURN_STATUSES = ["return_confirmed", "return_cancelled", "return_rejected"];
const FINISHED_DISPUTE_STATUSES = ["resolved", "closed", "won", "lost", "denied", "dismissed", "refunded", "withdrawn"];

export class AccountDeletionBlockedError extends Error {
    blockers: string[];
    constructor(blockers: string[]) {
        super(`You can't delete your account yet: ${blockers.join(" ")}`);
        this.name = "AccountDeletionBlockedError";
        this.blockers = blockers;
    }
}

async function countIfTableExists(
    client: PoolClient,
    tableName: string,
    sql: string,
    params: unknown[]
): Promise<number> {
    if (!(await tableExists(client, tableName))) return 0;
    const { rows } = await client.query<{ n: string }>(sql, params);
    return Number(rows[0]?.n ?? 0);
}

/**
 * Reasons the account can't be deleted yet, covering both the buyer side
 * and any shops the user owns. Empty when deletion is allowed.
 */
export async function getAccountDeletionBlockers(userId: number, client?: PoolClient): Promise<string[]> {
    const ownClient = client ? null : await (await db()).connect();
    const c = client ?? ownClient!;
    try {
        const uid = String(userId);
        const ownedShopIds = "SELECT id::text FROM shops WHERE ownerid = $1::int";

        const orders = await countIfTableExists(
            c,
            "orders",
            `SELECT COUNT(*) AS n FROM orders
             WHERE (customer_id = $1 OR shop_id IN (${ownedShopIds}))
               AND LOWER(COALESCE(fulfillment_status, '')) <> ALL($2::text[])`,
            [uid, FINISHED_ORDER_STATUSES]
        );
        const returns = await countIfTableExists(
            c,
            "returns",
            `SELECT COUNT(*) AS n FROM returns
             WHERE (customer_id = $1 OR shop_id IN (${ownedShopIds}))
               AND LOWER(COALESCE(status, '')) <> ALL($2::text[])`,
            [uid, FINISHED_RETURN_STATUSES]
        );
        const disputes = await countIfTableExists(
            c,
            "disputes",
            `SELECT COUNT(*) AS n FROM disputes d
             WHERE (d.customer_id = $1::int
                    OR d.order_id IN (SELECT o.id FROM orders o WHERE o.shop_id IN (${ownedShopIds})))
               AND LOWER(COALESCE(d.status, '')) <> ALL($2::text[])`,
            [uid, FINISHED_DISPUTE_STATUSES]
        );
        const walletKobo = await countIfTableExists(
            c,
            "wallets",
            "SELECT COALESCE(SUM(balance_kobo), 0) AS n FROM wallets WHERE user_id = $1::int",
            [uid]
        );

        const blockers: string[] = [];
        if (orders > 0) blockers.push(`You have ${orders} order${orders === 1 ? "" : "s"} still in progress.`);
        if (returns > 0) blockers.push(`You have ${returns} return${returns === 1 ? "" : "s"} still in progress.`);
        if (disputes > 0) blockers.push(`You have ${disputes} open dispute${disputes === 1 ? "" : "s"}.`);
        if (walletKobo > 0) {
            const naira = (walletKobo / 100).toLocaleString("en-NG", { minimumFractionDigits: 2 });
            blockers.push(`Your wallet still has ₦${naira}. Withdraw it first.`);
        }
        return blockers;
    } finally {
        ownClient?.release();
    }
}

function normalizeProvider(value: unknown): "local" | "google" | "facebook" | "apple" {
    const provider = String(value ?? "local").trim().toLowerCase();
    if (provider === "google" || provider === "facebook" || provider === "apple") {
        return provider;
    }
    return "local";
}

function validateOAuthReauthWindow(when: string | undefined): boolean {
    if (!when) return false;
    const parsed = Date.parse(when);
    if (!Number.isFinite(parsed)) return false;
    return Date.now() - parsed <= OAUTH_REAUTH_WINDOW_MS;
}

function verifyOAuthReauthTokenForUser(token: string | undefined, userId: number): boolean {
    if (!token) return false;
    try {
        const decoded = jwt.verify(String(token), JWT_SECRET) as {
            id?: number | string;
            iat?: number;
        };
        const tokenUserId = Number(decoded?.id);
        if (!Number.isFinite(tokenUserId) || tokenUserId <= 0) return false;
        if (tokenUserId !== userId) return false;
        const iatMs = Number(decoded?.iat ?? 0) * 1000;
        if (!Number.isFinite(iatMs) || iatMs <= 0) return false;
        return Date.now() - iatMs <= OAUTH_REAUTH_WINDOW_MS;
    } catch {
        return false;
    }
}

/** Full name must include at least a first and last name (split on whitespace). */
export function requireTwoNameParts(input: {
    fname?: unknown;
    lname?: unknown;
    name?: unknown;
}): { fname: string; lname: string } {
    const combined = [input.name, input.fname, input.lname]
        .map((part) => String(part ?? "").trim())
        .filter(Boolean)
        .join(" ")
        .trim();
    const parts = combined.split(/\s+/).filter(Boolean);
    const first = parts[0];
    if (!first || parts.length < 2) {
        throw new Error("Enter your full name (first and last name).");
    }
    return {
        fname: first,
        lname: parts.slice(1).join(" "),
    };
}

export async function SignupService(payload: NewUserDocument & { src: string; deviceId: string; deviceToken: string; name?: string; whatsappRegistrationToken?: string }) {
    const registrationToken = typeof payload.whatsappRegistrationToken === "string" ? payload.whatsappRegistrationToken.trim() : "";
    let verifiedWhatsApp: { e164: string; subscriber: string | null } | null = null;
    if (registrationToken) {
        const { consumeWhatsAppRegistration } = await import("./whatsappOtp.js");
        verifiedWhatsApp = await consumeWhatsAppRegistration(registrationToken, payload.phone);
    }
    const fname = String(payload.fname ?? "").replace(/\s+/g, " ").trim();
    const lname = String(payload.lname ?? "").replace(/\s+/g, " ").trim();
    if (registrationToken) {
        if (!fname || !lname) throw new Error("Enter your first name and last name.");
        if (fname.length > 100 || lname.length > 100) throw new Error("Enter a shorter first name and last name.");
    }
    const names = registrationToken ? { fname, lname } : requireTwoNameParts(payload);
    const phoneVal = requireNigerianMobile(verifiedWhatsApp?.subscriber ?? payload.phone);
    const email = storedUserEmail(payload.email);
    const signupPassword = registrationToken && !String(payload.password ?? "").trim()
        ? phoneVal
        : payload.password;
    payload = {
        ...payload,
        fname: names.fname,
        lname: names.lname,
        email,
        phone: phoneVal as unknown as number,
        password: String(signupPassword ?? ""),
        provider: registrationToken ? "local" : payload.provider,
        role: payload.role || "customer",
    };

    const userDoc = payload.email ? await model.findUserByEmail(payload.email) : [];

    // Check if user exists and has deleted account
    if (userDoc.length > 0 && userDoc[0].accountstatus === "deleted") {
        const userId = userDoc[0].id;

        // Update profile with new data and reactivate account
        await model.updateProfile({ ...payload, id: userId });
        await model.recreateProfile({ id: userId });

        // Fetch updated user data
        const updatedUser = await model.findUserById(userId);
        const { password, ...userWithoutPassword } = updatedUser[0];

        if (verifiedWhatsApp) {
            const { databaseOtpStore } = await import("./whatsappOtp.js");
            await databaseOtpStore.markWhatsAppVerified(userId, {
                e164: verifiedWhatsApp.e164,
                country: "NG",
                national: verifiedWhatsApp.subscriber ?? phoneVal,
                subscriber: verifiedWhatsApp.subscriber,
            });
        }

        // Generate JWT token
        const token = jwt.sign(
            { id: userId, email: updatedUser[0].email },
            JWT_SECRET,
            { expiresIn: "7d" }
        );

        return {
            token,
            user: userWithoutPassword
        };
    }
    // Check if email already exists
    if (payload.email) {
        const emailExists = await model.countEmail(payload.email);
        if (emailExists > 0) {
            throw new Error("Email already registered");
        }
    }

    const phoneExists = await model.countPhone(phoneVal);
    if (phoneExists > 0) {
        throw new Error("Phone number already registered");
    }

    // Hash password
    const hashedPassword = await bcrypt.hash(payload.password, SALT_ROUNDS);

    // Create user
    const result = await model.createUserDoc({
        ...payload,
        password: hashedPassword
    });

    if (result === 0) {
        throw new Error("Failed to create user");
    }

    const users = payload.email
        ? await model.findUserByEmail(payload.email)
        : await model.findUserByPhoneLogin(phoneVal, `234${phoneVal}`);
    if (users.length === 0) {
        throw new Error("Failed to load created user");
    }
    const created = users[0];

    // create paystack DVA for user
    const paystack_created = await paystackTools.createDVAOnce({
        firstName: created.fname,
        lastName: created.lname?.trim() ? created.lname : created.fname[0],
        email: paystackCustomerEmail(created.email, created.phone),
        phone: `+234${created.phone}`
    });
    const userId = created.id;

    await storePaystackVirtualAccount({
        userId,
        phone: created.phone,
        customerCode: paystack_created.customerCode,
        accountNumber: paystack_created.accountNumber,
        accountName: paystack_created.accountName,
        bankName: paystack_created.bankName,
    });

    const { password, ...userWithoutPassword } = created;

    if (verifiedWhatsApp) {
        const { databaseOtpStore } = await import("./whatsappOtp.js");
        await databaseOtpStore.markWhatsAppVerified(created.id, {
            e164: verifiedWhatsApp.e164,
            country: "NG",
            national: verifiedWhatsApp.subscriber ?? phoneVal,
            subscriber: verifiedWhatsApp.subscriber,
        });
    }

    const token = jwt.sign(
        { id: created.id, email: created.email },
        JWT_SECRET,
        { expiresIn: "7d" }
    );

    return {
        token,
        user: userWithoutPassword
    };

}

/** After OAuth verifies identity — same token + user shape as email/password sign-in. */
export async function finalizeOAuthSession(userId: number): Promise<{ token: string; user: Record<string, unknown> }> {
    await model.resetLoginAttempts(userId);
    await model.updateLastLogin(userId);
    const users = await model.findUserById(userId);
    if (users.length === 0) {
        throw new Error("User not found");
    }
    const user = users[0];
    const { password, ...userWithoutPassword } = user;
    const token = jwt.sign(
        { id: user.id, email: user.email },
        JWT_SECRET,
        { expiresIn: "7d" }
    );
    return {
        token,
        user: userWithoutPassword as Record<string, unknown>
    };
}

export async function SigninService(payload: AuthData) {
    const email = String(payload.email ?? "").trim();
    const phoneRaw = String(payload.phone ?? "").trim() || (!email.includes("@") ? email : "");
    let users;
    if (phoneRaw) {
        const { normalizeInternationalPhone } = await import("../utils/internationalPhone.js");
        const phone = normalizeInternationalPhone(phoneRaw);
        if (!phone) throw new Error("Enter a valid phone or WhatsApp number");
        users = await model.findUserByPhoneLogin(phone.subscriber, phone.e164);
        if (users.length === 0) {
            throw new Error("phone does not exist");
        }
        if (users.length > 1) {
            throw new Error("This phone number is linked to more than one account");
        }
    } else {
        users = await model.findUserByEmail(email);
        if (users.length === 0) {
            throw new Error("email does not exist");
        }
    }

    const user = users[0];

    // Verify password
    const passwordMatch = await bcrypt.compare(payload.password, user.password);

    if (!passwordMatch) {
        await model.recordFailedLoginAttempt(user.id);
        throw new Error("incorrect password");
    }

    // Reset login attempts on successful login
    await model.resetLoginAttempts(user.id);

    // Update last login
    await model.updateLastLogin(user.id);

    // Generate JWT token
    const token = jwt.sign(
        { id: user.id, email: user.email },
        JWT_SECRET,
        { expiresIn: "7d" }
    );
    if (payload.fcmToken) {
        await addUserDeviceToken(user.id, payload.fcmToken);
    }

    // Return user without password
    const { password, ...userWithoutPassword } = user;



    return {
        token,
        user: userWithoutPassword
    };
}

export async function UpdateProfileService(
    id: number,
    payload: Partial<NewUserDocument> & {
        preferredLanguage?: string | null;
        timezone?: string | null;
        location?: Record<string, unknown> | null;
    }
) {
    const result = await model.updateProfile({ ...payload, id });

    if (result.length === 0) {
        throw new Error("User not found");
    }

    const { password, ...userWithoutPassword } = result[0];
    return userWithoutPassword;
}

export async function UpdateRoleService(id: number, role: string) {
    // Check if user already exists
    const user = await model.findUserById(id);
    if (!user) {
        throw new Error("User not registered");
    }

    const result = await model.updateUserRoleById(id, role);

    if (result.length === 0) {
        throw new Error("User not found");
    }

    const { password, ...userWithoutPassword } = result[0];
    return userWithoutPassword;
}

export async function UpdateEmailService(id: number, email: string) {
    const existing = await model.findUserById(id);
    if (!existing || existing.length === 0) {
        throw new Error("User not found");
    }
    const previousEmail =
        existing[0].email != null && String(existing[0].email).trim() !== ""
            ? String(existing[0].email).trim()
            : "";

    // Check if email already exists
    const emailExists = await model.countEmail(email);
    if (emailExists > 0) {
        throw new Error("Email already in use");
    }

    const result = await model.updateUserEmailById(id, email);

    if (result.length === 0) {
        throw new Error("User not found");
    }

    await model.syncOwnedShopsAfterUserEmailChange(id, previousEmail || null, email);

    const { password, ...userWithoutPassword } = result[0];
    return userWithoutPassword;
}

export async function UpdatePhoneService(id: number, phone: string | number) {
    const phoneNorm = requireNigerianMobile(phone);

    const existing = await model.findUserById(id);
    if (!existing || existing.length === 0) {
        throw new Error("User not found");
    }
    const previousPhone =
        existing[0].phone != null && String(existing[0].phone).trim() !== ""
            ? String(existing[0].phone).trim()
            : "";
    const previousNorm = formatPhoneNumber(previousPhone) ?? "";
    if (previousNorm === phoneNorm) {
        const { password, ...userWithoutPassword } = existing[0];
        return userWithoutPassword;
    }

    const phoneExists = await model.countPhone(phoneNorm, id);
    if (phoneExists > 0) {
        throw new Error("Phone number already in use");
    }

    const result = await model.updateUserPhoneById(id, phoneNorm);

    if (result.length === 0) {
        throw new Error("User not found");
    }

    await model.syncOwnedShopsAfterUserPhoneChange(id, previousPhone || null, phoneNorm);
    await updateWalletAddressByUserId(id, phoneNorm);

    const { password, ...userWithoutPassword } = result[0];
    return userWithoutPassword;
}

export async function UpdatePhotoService(id: number, photo: string) {
    const result = await model.updatePhoto({ photo, id });

    if (result.length === 0) {
        throw new Error("User not found");
    }

    const { password, ...userWithoutPassword } = result[0];
    return userWithoutPassword;
}

export async function UpdatePasswordService(id: number, password: string) {
    // Hash new password
    const hashedPassword = await bcrypt.hash(password, SALT_ROUNDS);

    const result = await model.updatePassword({ id, password: hashedPassword });

    if (result.length === 0) {
        throw new Error("User not found");
    }

    return true;
}

export async function DeleteUserService(id: number, payload: DeleteAccountPayload = {}) {
    const userId = Number(id);
    if (!Number.isFinite(userId) || userId <= 0) {
        throw new Error("Invalid user id");
    }

    const pool = await db();
    const client = await pool.connect();
    try {
        await client.query("BEGIN");

        const userResult = await client.query<{
            id: number;
            email: string;
            password: string;
            provider: string;
        }>(
            `SELECT id, email, password, provider
             FROM users
             WHERE id = $1
             FOR UPDATE`,
            [userId]
        );

        const user = userResult.rows[0];
        if (!user) {
            throw new Error("User not found");
        }

        const provider = normalizeProvider(user.provider);
        if (provider === "local") {
            const password = String(payload.password ?? "");
            if (!password) {
                throw new Error("Password is required to delete your account.");
            }
            const isPasswordValid = await bcrypt.compare(password, user.password);
            if (!isPasswordValid) {
                throw new Error("Invalid password.");
            }
        } else {
            const providerMatches = payload.oauthProvider === provider;
            const reauthed = payload.oauthReauthenticated === true;
            const insideWindow = validateOAuthReauthWindow(payload.oauthReauthenticatedAt);
            const hasValidReauthToken = verifyOAuthReauthTokenForUser(
                payload.oauthReauthToken,
                userId
            );

            if (!providerMatches || !reauthed || !insideWindow || !hasValidReauthToken) {
                throw new Error(
                    `Re-authentication with ${provider} is required to delete this account.`
                );
            }
        }

        const blockers = await getAccountDeletionBlockers(userId, client);
        if (blockers.length > 0) {
            throw new AccountDeletionBlockedError(blockers);
        }

        const anonymizedUserRef = `deleted_user_${userId}`;
        const redactedShippingAddress = "REDACTED_DUE_TO_ACCOUNT_DELETION";

        // Preserve transaction records while removing customer-identifying references.
        await executeIfTableExists(
            client,
            "orders",
            `UPDATE orders
             SET customer_id = $1,
                 shipping_address = $2,
                 updated_at = NOW()
             WHERE customer_id = $3`,
            [anonymizedUserRef, redactedShippingAddress, String(userId)]
        );

        await executeIfTableExists(
            client,
            "returns",
            `UPDATE returns
             SET customer_id = $1,
                 shipping_address = $2,
                 updated_at = NOW()
             WHERE customer_id = $3`,
            [anonymizedUserRef, redactedShippingAddress, String(userId)]
        );

        await executeIfTableExists(
            client,
            "reviews",
            `UPDATE reviews
             SET customer_id = $1,
                 updated_at = NOW()
             WHERE customer_id = $2`,
            [anonymizedUserRef, String(userId)]
        );

        await executeIfTableExists(
            client,
            "order_events",
            `UPDATE order_events
             SET actor_id = $1
             WHERE actor_id = $2`,
            [anonymizedUserRef, String(userId)]
        );

        await executeIfTableExists(
            client,
            "return_events",
            `UPDATE return_events
             SET actor_id = $1
             WHERE actor_id = $2`,
            [anonymizedUserRef, String(userId)]
        );

        // Wallet rows reference users without ON DELETE CASCADE.
        await executeIfTableExists(
            client,
            "wallet_transactions",
            `DELETE FROM wallet_transactions
             WHERE wallet_id IN (SELECT id FROM wallets WHERE user_id = $1)`,
            [userId]
        );
        await executeIfTableExists(
            client,
            "virtual_accounts",
            `DELETE FROM virtual_accounts
             WHERE wallet_id IN (SELECT id FROM wallets WHERE user_id = $1)`,
            [userId]
        );
        await executeIfTableExists(
            client,
            "wallets",
            "DELETE FROM wallets WHERE user_id = $1",
            [userId]
        );
        await executeIfTableExists(
            client,
            "escrow_transactions",
            "DELETE FROM escrow_transactions WHERE buyer_id = $1 OR vendor_id = $1",
            [userId]
        );

        // Best-effort cleanup before hard delete.
        await executeIfTableExists(client, "cart_items", "DELETE FROM cart_items WHERE user_id = $1", [userId]);
        await executeIfTableExists(client, "chat_message_reads", "DELETE FROM chat_message_reads WHERE user_id = $1", [userId]);
        await executeIfTableExists(client, "chat_room_participants", "DELETE FROM chat_room_participants WHERE user_id = $1", [userId]);

        await client.query(
            `UPDATE users
             SET devicetoken = '[]'::jsonb,
                 updatedat = NOW()
             WHERE id = $1`,
            [userId]
        );

        const deleteResult = await client.query(
            "DELETE FROM users WHERE id = $1 RETURNING id",
            [userId]
        );

        if (deleteResult.rowCount !== 1) {
            throw new Error("Failed to delete user account.");
        }

        await client.query("COMMIT");
        return true;
    } catch (error) {
        await client.query("ROLLBACK");
        throw error;
    } finally {
        client.release();
    }
}