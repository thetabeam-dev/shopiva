import bcrypt from "bcryptjs";
import type { Request, Response } from "express";
import { SignupService, SigninService, UpdateProfileService, UpdateEmailService, UpdatePhoneService, UpdatePhotoService, UpdatePasswordService, DeleteUserService, UpdateRoleService, AccountDeletionBlockedError, getAccountDeletionBlockers } from "../services/user.js";
import {
    RequestPasswordResetPinService,
    ResetPasswordWithPinService,
    VerifyPasswordResetPinService,
} from "../services/passwordRecovery.js";
import {
    RequestWalletPinResetService,
    ResetWalletPinService,
    VerifyWalletPinResetService,
} from "../services/walletPinRecovery.js";
import type { AuthRequest } from "../middleware/auth.js";
import { getOwnerPayoutAccount, getWalletByUserId, getWalletPinHash, getWalletRecipientByAddress, listWalletTransactions, replaceWalletPinHash, sendWalletToAddress, setWalletPinHash, withdrawFromWallet } from "../models/wallet.js";
import { nairaLabel, pushWalletFcm } from "../services/walletPush.js";
import { getIo } from "../index.js";
import {
    appRoleToNotificationRole,
    listNotifications,
    markNotificationRead,
} from "../services/notifications.js";
import paystackTools from "../utils/paystack.js";
import { paystack } from "../services/paystack.js";

export async function SignupController(req: Request, res: Response) {
    try {
        const { fname, lname, name, email, phone, provider, password, gender, role, src, deviceId, deviceToken, whatsappMarketingConsent, whatsappRegistrationToken } = req.body;
        
        const result = await SignupService({ fname, lname, name, email, phone, provider, password, gender, role, src, deviceId, deviceToken, whatsappMarketingConsent: whatsappMarketingConsent === true, whatsappRegistrationToken });
        
        res.status(201).json({
            message: "User created successfully",
            token: result.token,
            user: result.user
        });
    } catch (err) {
        res.status(400).json({
            error: err instanceof Error ? err.message : String(err)
        });
    }
}

function recoveryStatus(err: unknown): number {
    const status = err && typeof err === "object" && "status" in err ? Number((err as { status?: number }).status) : 400;
    return Number.isFinite(status) ? status : 400;
}

export async function ForgotPasswordController(req: Request, res: Response) {
    try {
        const result = await RequestPasswordResetPinService(req.body?.email);
        res.status(200).json({ ...result, message: "A PIN was sent to that email." });
    } catch (err) {
        res.status(recoveryStatus(err)).json({
            success: false,
            error: err instanceof Error ? err.message : String(err),
        });
    }
}

export async function VerifyPasswordPinController(req: Request, res: Response) {
    try {
        const result = await VerifyPasswordResetPinService(req.body?.email, req.body?.pin);
        res.status(200).json(result);
    } catch (err) {
        res.status(recoveryStatus(err)).json({
            success: false,
            error: err instanceof Error ? err.message : String(err),
        });
    }
}

export async function ActivateAccountController(req: Request, res: Response) {
    try {
        const { activateWhatsAppAccount } = await import("../whatsapp/registerCustomer.js");
        await activateWhatsAppAccount(req.body?.token);
        res.status(200).json({ success: true, message: "Account activated. You can now log in." });
    } catch (err) {
        res.status(400).json({
            success: false,
            error: err instanceof Error ? err.message : String(err),
        });
    }
}

export async function ResetPasswordController(req: Request, res: Response) {
    try {
        const result = await ResetPasswordWithPinService(
            req.body?.email,
            req.body?.resetToken,
            req.body?.newPassword,
        );
        res.status(200).json({ ...result, message: "Password updated." });
    } catch (err) {
        res.status(recoveryStatus(err)).json({
            success: false,
            error: err instanceof Error ? err.message : String(err),
        });
    }
}

export async function SigninController(req: Request, res: Response) {
    try {
        const { email, phone, password, fcmToken } = req.body;
        
        const result = await SigninService({ email, phone, password, fcmToken });
        
        res.status(200).json({
            message: "Login successful",
            token: result.token,
            user: result.user
        });
    } catch (err) {
        res.status(401).json({
            error: err instanceof Error ? err.message : String(err)
        });
    }
}

export async function DeleteUserController(req: Request, res: Response) {
    try {
        if (!req.params?.id) {
            res.status(401).json({ error: "Unauthorized" });
            return;
        }

        const authReq = req as AuthRequest;
        if (Number(authReq.user?.id) !== Number(req.params.id)) {
            res.status(403).json({ error: "Forbidden" });
            return;
        }

        await DeleteUserService(Number(req.params.id), {
            password: req.body?.password,
            oauthProvider: req.body?.oauthProvider,
            oauthReauthenticated: req.body?.oauthReauthenticated,
            oauthReauthenticatedAt: req.body?.oauthReauthenticatedAt,
            oauthReauthToken: req.body?.oauthReauthToken,
        });
        
        res.status(200).json({
            success: true,
            message: "Account deleted successfully."
        });
    } catch (err) {
        if (err instanceof AccountDeletionBlockedError) {
            res.status(409).json({ error: err.message, blockers: err.blockers });
            return;
        }
        const message = err instanceof Error ? err.message : String(err);
        if (message.toLowerCase().includes("invalid password")) {
            res.status(403).json({ error: message });
            return;
        }
        if (message.toLowerCase().includes("required") || message.toLowerCase().includes("reauth")) {
            res.status(422).json({ error: message });
            return;
        }
        if (message.toLowerCase().includes("not found")) {
            res.status(404).json({ error: message });
            return;
        }
        res.status(500).json({ error: message });
    }
}

export async function AccountDeletionCheckController(req: AuthRequest, res: Response) {
    const userId = Number(req.user?.id);
    if (!Number.isFinite(userId) || userId <= 0) {
        res.status(401).json({ error: "Unauthorized" });
        return;
    }
    try {
        const blockers = await getAccountDeletionBlockers(userId);
        res.status(200).json({ canDelete: blockers.length === 0, blockers });
    } catch (err) {
        res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
}

export async function DeleteMyAccountController(req: AuthRequest, res: Response) {
    try {
        const userId = Number(req.user?.id);
        if (!Number.isFinite(userId) || userId <= 0) {
            res.status(401).json({ error: "Unauthorized" });
            return;
        }

        await DeleteUserService(userId, {
            password: req.body?.password,
            oauthProvider: req.body?.oauthProvider,
            oauthReauthenticated: req.body?.oauthReauthenticated,
            oauthReauthenticatedAt: req.body?.oauthReauthenticatedAt,
            oauthReauthToken: req.body?.oauthReauthToken,
        });

        res.status(200).json({
            success: true,
            message: "Account deleted successfully."
        });
    } catch (err) {
        if (err instanceof AccountDeletionBlockedError) {
            res.status(409).json({ error: err.message, blockers: err.blockers });
            return;
        }
        const message = err instanceof Error ? err.message : String(err);
        if (message.toLowerCase().includes("invalid password")) {
            res.status(403).json({ error: message });
            return;
        }
        if (message.toLowerCase().includes("required") || message.toLowerCase().includes("reauth")) {
            res.status(422).json({ error: message });
            return;
        }
        if (message.toLowerCase().includes("not found")) {
            res.status(404).json({ error: message });
            return;
        }
        res.status(500).json({ error: message });
    }
}

export async function UpdateEmailController(req: Request, res: Response) {
    try {
        if (!req.params?.id) {
            res.status(401).json({ error: "Unauthorized" });
            return;
        }

        const { email } = req.body;
        const result = await UpdateEmailService(req.params.id as unknown as number, email);
        
        res.status(200).json({
            message: "Email updated successfully",
            user: result
        });
    } catch (err) {
        res.status(400).json({
            error: err instanceof Error ? err.message : String(err)
        });
    }
}

export async function UpdateRoleController(req: Request, res: Response) {
    try {
        if (!req.params?.id) {
            res.status(401).json({ error: "Unauthorized" });
            return;
        }

        const { role } = req.body;
        const result = await UpdateRoleService(req.params.id as unknown as number, role);
        
        res.status(200).json({
            message: "Role updated successfully",
            user: result
        });
    } catch (err) {
        res.status(400).json({
            error: err instanceof Error ? err.message : String(err)
        });
    }
}

export async function UpdatePhoneController(req: Request, res: Response) {
    try {
        if (!req.params?.id) {
            res.status(401).json({ error: "Unauthorized" });
            return;
        }

        const { phone } = req.body;
        const result = await UpdatePhoneService(req.params.id as unknown as number, phone);
        
        res.status(200).json({
            message: "Phone updated successfully",
            user: result
        });
    } catch (err) {
        console.log(err)
        res.status(400).json({
            error: err instanceof Error ? err.message : String(err)
        });
    }
}

export async function UpdatePhotoController(req: Request, res: Response) {
    try {
        if (!req.params?.id) {
            res.status(401).json({ error: "Unauthorized" });
            return;
        }

        const { photo } = req.body;
        const result = await UpdatePhotoService(req.params.id as unknown as number, photo);
        
        res.status(200).json({
            message: "Photo updated successfully",
            user: result
        });
    } catch (err) {
        res.status(400).json({
            error: err instanceof Error ? err.message : String(err)
        });
    }
}

export async function UpdateProfileController(req: Request, res: Response) {
    try {
        if (!req.params?.id) {
            res.status(401).json({ error: "Unauthorized" });
            return;
        }

        const { fname, lname, gender, preferredLanguage, timezone, location } = req.body;
        const result = await UpdateProfileService(req.params.id as unknown as number, {
            fname,
            lname,
            gender,
            preferredLanguage,
            timezone,
            ...(location != null &&
            typeof location === "object" &&
            !Array.isArray(location)
                ? { location: location as Record<string, unknown> }
                : {}),
        });
        
        res.status(200).json({
            message: "Profile updated successfully",
            user: result
        });
    } catch (err) {
        res.status(400).json({
            error: err instanceof Error ? err.message : String(err)
        });
    }
}

export async function UpdatePasswordController(req: Request, res: Response) {
    try {
        if (!req.params?.id) {
            res.status(401).json({ error: "Unauthorized" });
            return;
        }

        const { password } = req.body;
        const result = await UpdatePasswordService(req.params.id as unknown as number, password);
        
        res.status(200).json({
            message: "Password updated successfully"
        });
    } catch (err) {
        res.status(400).json({
            error: err instanceof Error ? err.message : String(err)
        });
    }
}

function walletPinDigits(value: unknown) {
    return String(value ?? "").replace(/\D/g, "");
}

export async function RequestWalletPinResetController(req: Request, res: Response) {
    try {
        const userId = Number((req as AuthRequest).user?.id);
        const result = await RequestWalletPinResetService(userId, req.body?.email);
        res.status(200).json({ ...result, message: "A PIN was sent to that email." });
    } catch (err) {
        res.status(recoveryStatus(err)).json({
            success: false,
            error: err instanceof Error ? err.message : String(err),
        });
    }
}

export async function VerifyWalletPinResetController(req: Request, res: Response) {
    try {
        const userId = Number((req as AuthRequest).user?.id);
        const result = await VerifyWalletPinResetService(userId, req.body?.pin);
        res.status(200).json(result);
    } catch (err) {
        res.status(recoveryStatus(err)).json({
            success: false,
            error: err instanceof Error ? err.message : String(err),
        });
    }
}

export async function ResetWalletPinController(req: Request, res: Response) {
    try {
        const userId = Number((req as AuthRequest).user?.id);
        const result = await ResetWalletPinService(
            userId,
            req.body?.resetToken,
            req.body?.pin,
            req.body?.confirm,
        );
        res.status(200).json({ ...result, message: "Wallet PIN updated." });
    } catch (err) {
        res.status(recoveryStatus(err)).json({
            success: false,
            error: err instanceof Error ? err.message : String(err),
        });
    }
}

export async function CreateWalletPinController(req: Request, res: Response) {
    try {
        const userId = Number((req as AuthRequest).user?.id);
        if (!Number.isFinite(userId) || userId <= 0) {
            res.status(401).json({ error: "Unauthorized" });
            return;
        }
        const pin = walletPinDigits(req.body?.pin);
        const confirm = walletPinDigits(req.body?.confirm);
        if (pin.length !== 4 || confirm.length !== 4) {
            res.status(400).json({ error: "PIN must be 4 digits." });
            return;
        }
        if (pin !== confirm) {
            res.status(400).json({ error: "PIN and confirmation do not match." });
            return;
        }
        const wallet = await getWalletByUserId(userId);
        if (!wallet) {
            res.status(404).json({ error: "Wallet not found." });
            return;
        }
        if (wallet.has_pin) {
            res.status(409).json({ error: "This wallet already has a PIN." });
            return;
        }
        const hash = await bcrypt.hash(pin, 10);
        const saved = await setWalletPinHash(userId, hash);
        if (!saved) {
            res.status(409).json({ error: "This wallet already has a PIN." });
            return;
        }
        res.status(200).json({ message: "Wallet PIN created." });
    } catch (err) {
        res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
}

export async function ChangeWalletPinController(req: Request, res: Response) {
    try {
        const userId = Number((req as AuthRequest).user?.id);
        if (!Number.isFinite(userId) || userId <= 0) {
            res.status(401).json({ error: "Unauthorized" });
            return;
        }
        const current = walletPinDigits(req.body?.current);
        const pin = walletPinDigits(req.body?.pin);
        const confirm = walletPinDigits(req.body?.confirm);
        if (current.length !== 4 || pin.length !== 4 || confirm.length !== 4) {
            res.status(400).json({ error: "Each PIN must be 4 digits." });
            return;
        }
        if (pin !== confirm) {
            res.status(400).json({ error: "New PIN and confirmation do not match." });
            return;
        }
        const hash = await getWalletPinHash(userId);
        if (!hash) {
            res.status(404).json({ error: "Create a wallet PIN first." });
            return;
        }
        const match = await bcrypt.compare(current, hash);
        if (!match) {
            res.status(400).json({ error: "Current PIN is incorrect." });
            return;
        }
        const nextHash = await bcrypt.hash(pin, 10);
        const saved = await replaceWalletPinHash(userId, nextHash);
        if (!saved) {
            res.status(404).json({ error: "Create a wallet PIN first." });
            return;
        }
        res.status(200).json({ message: "Wallet PIN updated." });
    } catch (err) {
        res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
}

export async function VerifyWalletPinController(req: Request, res: Response) {
    try {
        const userId = Number((req as AuthRequest).user?.id);
        if (!Number.isFinite(userId) || userId <= 0) {
            res.status(401).json({ error: "Unauthorized" });
            return;
        }
        const pin = walletPinDigits(req.body?.pin);
        if (pin.length !== 4) {
            res.status(400).json({ error: "PIN must be 4 digits." });
            return;
        }
        const hash = await getWalletPinHash(userId);
        if (!hash) {
            res.status(404).json({ error: "Create a wallet PIN first." });
            return;
        }
        const match = await bcrypt.compare(pin, hash);
        if (!match) {
            res.status(400).json({ error: "Incorrect PIN." });
            return;
        }
        res.status(200).json({ valid: true });
    } catch (err) {
        res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
}

export async function GetWalletRecipientController(req: Request, res: Response) {
    try {
        const userId = Number((req as AuthRequest).user?.id);
        if (!Number.isFinite(userId) || userId <= 0) {
            res.status(401).json({ error: "Unauthorized" });
            return;
        }
        const address = String(req.query.address ?? "").trim();
        if (!address) {
            res.status(400).json({ error: "Enter a wallet address." });
            return;
        }
        const recipient = await getWalletRecipientByAddress(address);
        if (!recipient) {
            res.status(404).json({ error: "No wallet found for this address." });
            return;
        }
        res.status(200).json({
            recipient: {
                id: recipient.id,
                fname: recipient.fname,
                lname: recipient.lname,
                phone: recipient.phone,
                photo: recipient.photo,
                address: recipient.address,
                account_number: recipient.account_number,
                account_name: recipient.account_name,
                bank_name: recipient.bank_name,
            },
        });
    } catch (err) {
        res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
}

function emitWalletUpdate(snapshot: { userId: number; balance_kobo: unknown; transactions: unknown }) {
    getIo().to(`user:${snapshot.userId}`).emit("wallet_credited", {
        balance_kobo: snapshot.balance_kobo,
        transactions: snapshot.transactions,
    });
}

export async function SendWalletController(req: Request, res: Response) {
    try {
        const userId = Number((req as AuthRequest).user?.id);
        if (!Number.isFinite(userId) || userId <= 0) {
            res.status(401).json({ error: "Unauthorized" });
            return;
        }
        const pin = walletPinDigits(req.body?.pin);
        if (pin.length !== 4) {
            res.status(400).json({ error: "PIN must be 4 digits." });
            return;
        }
        const hash = await getWalletPinHash(userId);
        if (!hash) {
            res.status(404).json({ error: "Create a wallet PIN first." });
            return;
        }
        const match = await bcrypt.compare(pin, hash);
        if (!match) {
            res.status(400).json({ error: "Incorrect PIN." });
            return;
        }
        const amountNaira = Number(req.body?.amount);
        const result = await sendWalletToAddress(
            userId,
            String(req.body?.address ?? ""),
            Math.round(amountNaira * 100),
            String(req.body?.remark ?? ""),
        );
        emitWalletUpdate(result.sender);
        emitWalletUpdate(result.recipient);
        const sent = nairaLabel(amountNaira);
        await pushWalletFcm(result.sender.userId, "Money sent", `You sent ${sent}.`);
        await pushWalletFcm(result.recipient.userId, "Money received", `You received ${sent}.`);
        res.status(200).json({
            message: "Money sent.",
            balance_kobo: result.sender.balance_kobo,
            transactions: result.sender.transactions,
        });
    } catch (err) {
        const status = typeof err === "object" && err && "status" in err ? Number((err as { status?: number }).status) : 500;
        res.status(Number.isFinite(status) ? status : 500).json({
            error: err instanceof Error ? err.message : String(err),
        });
    }
}

export async function WithdrawWalletController(req: Request, res: Response) {
    try {
        const userId = Number((req as AuthRequest).user?.id);
        if (!Number.isFinite(userId) || userId <= 0) {
            res.status(401).json({ error: "Unauthorized" });
            return;
        }
        const pin = walletPinDigits(req.body?.pin);
        if (pin.length !== 4) {
            res.status(400).json({ error: "PIN must be 4 digits." });
            return;
        }
        const hash = await getWalletPinHash(userId);
        if (!hash) {
            res.status(404).json({ error: "Create a wallet PIN first." });
            return;
        }
        const match = await bcrypt.compare(pin, hash);
        if (!match) {
            res.status(400).json({ error: "Incorrect PIN." });
            return;
        }
        const amountNaira = Number(req.body?.amount);
        const payout = await getOwnerPayoutAccount(userId);
        const recipient = String(payout?.provider_recipient_id ?? "").trim();
        if (!payout || !recipient) {
            res.status(400).json({ error: "Set up a payout account before withdrawing." });
            return;
        }
        const reference = paystack.generateRefId("WDR");
        const transfer = await paystack.initiateTransfer({
            amount: amountNaira,
            recipient,
            reason: "Wallet withdrawal",
            reference,
        }) as { status?: boolean; message?: string };
        if (!transfer?.status) {
            res.status(400).json({ error: transfer?.message || "Could not start the transfer." });
            return;
        }
        const bank = String(payout.bank_name ?? "").trim();
        const accountNumber = String(payout.account_number ?? "").trim();
        const accountName = String(payout.account_name ?? "").trim();
        const result = await withdrawFromWallet(
            userId,
            Math.round(amountNaira * 100),
            [bank, accountNumber, accountName].filter(Boolean).join(" · ") || "Wallet withdrawal",
        );
        emitWalletUpdate(result);
        await pushWalletFcm(result.userId, "Withdrawal", `${nairaLabel(amountNaira)} was withdrawn from your wallet.`);
        res.status(200).json({
            message: "Withdrawal recorded.",
            balance_kobo: result.balance_kobo,
            transactions: result.transactions,
        });
    } catch (err) {
        const status = typeof err === "object" && err && "status" in err ? Number((err as { status?: number }).status) : 500;
        res.status(Number.isFinite(status) ? status : 500).json({
            error: err instanceof Error ? err.message : String(err),
        });
    }
}

export async function ListWalletTransactionsController(req: Request, res: Response) {
    try {
        const userId = Number((req as AuthRequest).user?.id);
        if (!Number.isFinite(userId) || userId <= 0) {
            res.status(401).json({ error: "Unauthorized" });
            return;
        }
        const transactions = await listWalletTransactions(userId);
        res.status(200).json({ transactions });
    } catch (err) {
        res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
}

export async function GetWalletController(req: Request, res: Response) {
    try {
        const userId = Number((req as AuthRequest).user?.id);
        if (!Number.isFinite(userId) || userId <= 0) {
            res.status(401).json({ error: "Unauthorized" });
            return;
        }
        const wallet = await getWalletByUserId(userId);
        res.status(200).json({ wallet });
    } catch (err) {
        res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
}

export async function ListNotificationsController(req: Request, res: Response) {
    try {
        const user = (req as AuthRequest).user;
        const userId = Number(user?.id);
        const role = appRoleToNotificationRole(req.query.role);
        if (!Number.isFinite(userId) || userId <= 0) {
            res.status(401).json({ error: "Unauthorized" });
            return;
        }
        if (!role) {
            res.status(400).json({ error: "role must be buyer or vendor" });
            return;
        }
        const notifications = await listNotifications(userId, role);
        res.status(200).json({ notifications });
    } catch (err) {
        res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
}

export async function MarkNotificationReadController(req: Request, res: Response) {
    try {
        const user = (req as AuthRequest).user;
        const userId = Number(user?.id);
        const notificationId = Number(req.params.notificationId);
        if (!Number.isFinite(userId) || userId <= 0) {
            res.status(401).json({ error: "Unauthorized" });
            return;
        }
        if (!Number.isFinite(notificationId)) {
            res.status(400).json({ error: "Invalid notification id" });
            return;
        }
        const notification = await markNotificationRead(userId, notificationId);
        if (!notification) {
            res.status(404).json({ error: "Notification not found" });
            return;
        }
        res.status(200).json({ notification });
    } catch (err) {
        res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
}
