"use client";

import { useEffect, useState } from "react";
import {
    IoCartOutline,
    IoCompassOutline,
    IoHeadsetOutline,
    IoPersonOutline,
    IoSearch,
    IoWalletOutline,
} from "react-icons/io5";
import Link from "next/link";
import AccountMenu from "./AccountMenu";
import { getCookie } from "../../reusables/verifyAuth";
import { saveCustomerAccountHint } from "../../reusables/customerAccountHint";
import { VENDOR_CART_EVENT, fetchVendorCartLines } from "../../lib/vendorCart";
import Image from "next/image";

function displayNameFromSession(data) {
    if (!data || typeof data !== "object") return "Account";
    const raw =
        data.fname ||
        data.name ||
        (typeof data.email === "string" ? data.email.split("@")[0] : "") ||
        "";
    const first = String(raw).trim().split(/\s+/)[0];
    if (!first) return "Account";
    return first.charAt(0).toUpperCase() + first.slice(1);
}

export default function CustomerHeader() {
    const [sessionName, setSessionName] = useState(null);
    const [cartCount, setCartCount] = useState(0);

    useEffect(() => {
        let cancelled = false;
        const headers = { "Content-Type": "application/json" };
        const token = getCookie("customer_secret");
        if (token) headers.Authorization = `Bearer ${token}`;

        fetch("/api/user/authorization", {
            method: "POST",
            headers,
            credentials: "include",
            body: JSON.stringify({ role: "customer" }),
        })
            .then(async (res) => {
                const payload = await res.json().catch(() => ({}));
                if (cancelled) return;
                if (res.ok && payload.bool) {
                    setSessionName(displayNameFromSession(payload.data));
                    saveCustomerAccountHint({
                        email: payload.data?.email,
                        name: displayNameFromSession(payload.data),
                    });
                } else {
                    setSessionName(null);
                }
            })
            .catch(() => {
                if (!cancelled) setSessionName(null);
            });

        return () => {
            cancelled = true;
        };
    }, []);


    const signedIn = Boolean(sessionName);

    // number of items across the buyer's vendor carts (badge on the cart icon)
    useEffect(() => {
        if (!signedIn) {
            setCartCount(0);
            return undefined;
        }
        let cancelled = false;
        const load = () => {
            fetchVendorCartLines()
                .then((lines) => {
                    if (cancelled) return;
                    setCartCount(lines.reduce((sum, line) => sum + Math.max(1, Number(line.qty) || 1), 0));
                })
                .catch(() => {
                    if (!cancelled) setCartCount(0);
                });
        };
        load();
        window.addEventListener(VENDOR_CART_EVENT, load);
        window.addEventListener("pageshow", load);
        return () => {
            cancelled = true;
            window.removeEventListener(VENDOR_CART_EVENT, load);
            window.removeEventListener("pageshow", load);
        };
    }, [signedIn]);

    return (
        <>
            <header className="buyer-header">
                <Link href="/" aria-label="DeeDyte home" style={{ display: "inline-flex", flex: "0 0 auto" }}>
                    <Image src="/Deedyte.png" alt="DeeDyte" className="buyer-header__logo" unoptimized width={400} height={400} />
                </Link>

                <form
                    className="buyer-search"
                    role="search"
                    onSubmit={(event) => event.preventDefault()}
                >
                    <input
                        type="search"
                        name="q"
                        placeholder="What are you searching for?"
                        aria-label="Search"
                    />
                    <button type="submit" className="buyer-search__btn" aria-label="Search">
                        <IoSearch size={16} color="#fff" />
                    </button>
                </form>

                <div className="buyer-header-group">
                    <Link
                        className="buyer-auth"
                        href={signedIn ? "/user-profile" : "/orders"}
                        aria-label={signedIn ? `Account, ${sessionName}` : "Register or login"}
                    >
                        <IoPersonOutline size={20} />
                        <div className="buyer-auth__copy">
                            <small className="buyer-auth__hello">
                                {signedIn ? `Hi, ${sessionName}` : "Register / Login"}
                            </small>
                            <small className="buyer-auth__label">Order & Account</small>
                        </div>
                    </Link>
                    <Link className="buyer-explore" href="/explore" aria-label="Explore shops" title="Explore">
                        <IoCompassOutline size={20} />
                        <small>Explore</small>
                    </Link>
                    {signedIn ? <AccountMenu classPrefix="buyer-menu" /> : null}
                    {signedIn ? (
                        <Link
                            className="buyer-cart"
                            href="/cart"
                            aria-label={cartCount > 0 ? `Vendor carts, ${cartCount} items` : "Vendor carts"}
                            title="Cart"
                        >
                            <IoCartOutline size={20} />
                            {cartCount > 0 ? (
                                <span className="buyer-cart__badge">{cartCount > 99 ? "99+" : cartCount}</span>
                            ) : null}
                        </Link>
                    ) : null}
                    {signedIn ? (
                        <Link className="buyer-wallet" href="/wallet" aria-label="Wallet" title="Wallet">
                            <IoWalletOutline size={20} />
                            <small>Wallet</small>
                        </Link>
                    ) : null}
                    <Link className="buyer-support" href={"/support"} aria-label="Support" title="Support">
                        <IoHeadsetOutline size={20} />
                        <small>Support</small>
                    </Link>
                </div>

            </header>
        </>
    )
}