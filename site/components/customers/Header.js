"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import {
    IoAlertCircleOutline,
    IoCartOutline,
    IoClose,
    IoCompassOutline,
    IoHeadsetOutline,
    IoMenuOutline,
    IoPersonOutline,
    IoReceiptOutline,
    IoReturnUpBackOutline,
    IoSearch,
    IoWalletOutline,
} from "react-icons/io5";
import Link from "next/link";
import { usePathname } from "next/navigation";
import AccountMenu from "./AccountMenu";
import { getCookie } from "../../reusables/verifyAuth";
import { saveCustomerAccountHint } from "../../reusables/customerAccountHint";
import { VENDOR_CART_EVENT, fetchVendorCartLines } from "../../lib/vendorCart";
import Image from "next/image";
import "./assets/buyer-header.css";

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

function DrawerLink({ href, label, description, Icon, onNavigate, badge }) {
    return (
        <Link href={href} className="buyer-nav-drawer__link" onClick={onNavigate}>
            <span className="buyer-nav-drawer__icon">
                <Icon size={20} />
            </span>
            <span className="buyer-nav-drawer__copy">
                <span className="buyer-nav-drawer__label">
                    {label}
                    {badge ? ` (${badge})` : ""}
                </span>
                {description ? <small className="buyer-nav-drawer__desc">{description}</small> : null}
            </span>
        </Link>
    );
}

export default function CustomerHeader({ locked = false }) {
    const pathname = usePathname();
    const [sessionName, setSessionName] = useState(null);
    const [cartCount, setCartCount] = useState(0);
    const [menuOpen, setMenuOpen] = useState(false);
    const [menuMounted, setMenuMounted] = useState(false);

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

    useEffect(() => {
        setMenuMounted(true);
    }, []);

    useEffect(() => {
        setMenuOpen(false);
    }, [pathname]);

    useEffect(() => {
        const media = window.matchMedia("(min-width: 900px)");
        const onChange = () => {
            if (media.matches) setMenuOpen(false);
        };
        media.addEventListener("change", onChange);
        return () => media.removeEventListener("change", onChange);
    }, []);

    useEffect(() => {
        if (!menuOpen) return undefined;
        const onKeyDown = (event) => {
            if (event.key === "Escape") setMenuOpen(false);
        };
        const previousOverflow = document.body.style.overflow;
        document.body.style.overflow = "hidden";
        document.addEventListener("keydown", onKeyDown);
        return () => {
            document.body.style.overflow = previousOverflow;
            document.removeEventListener("keydown", onKeyDown);
        };
    }, [menuOpen]);

    const closeMenu = () => setMenuOpen(false);
    const cartBadge = cartCount > 0 ? (cartCount > 99 ? "99+" : String(cartCount)) : "";

    return (
        <>
            <header className={`buyer-header${locked ? " buyer-header--locked" : ""}`}>
                {locked ? (
                    <span aria-label="DeeDyte" style={{ display: "inline-flex", flex: "0 0 auto" }}>
                        <Image src="/Deedyte.png" alt="DeeDyte" className="buyer-header__logo" unoptimized width={400} height={400} />
                    </span>
                ) : (
                    <Link href="/" aria-label="DeeDyte home" style={{ display: "inline-flex", flex: "0 0 auto" }}>
                        <Image src="/Deedyte.png" alt="DeeDyte" className="buyer-header__logo" unoptimized width={400} height={400} />
                    </Link>
                )}
                {locked ? null : (
                <>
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

                <div className="buyer-header-group buyer-header-group--desktop">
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

                <div className="buyer-header-group buyer-header-group--compact">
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
                    <button
                        type="button"
                        className="buyer-nav-toggle"
                        aria-label={menuOpen ? "Close menu" : "Open menu"}
                        aria-expanded={menuOpen}
                        aria-controls="buyer-nav-drawer"
                        onClick={() => setMenuOpen((value) => !value)}
                    >
                        {menuOpen ? <IoClose size={22} /> : <IoMenuOutline size={22} />}
                    </button>
                </div>
                </>
                )}
            </header>

            {!locked && menuMounted ? createPortal(
            <>
            <div
                className={`buyer-nav-overlay${menuOpen ? " is-open" : ""}`}
                onClick={closeMenu}
                aria-hidden={!menuOpen}
            />
            <aside
                id="buyer-nav-drawer"
                className={`buyer-nav-drawer${menuOpen ? " is-open" : ""}`}
                aria-hidden={!menuOpen}
                aria-label="Site menu"
            >
                <div className="buyer-nav-drawer__head">
                    <p className="buyer-nav-drawer__title">
                        {signedIn ? `Hi, ${sessionName}` : "Menu"}
                    </p>
                    <button
                        type="button"
                        className="buyer-nav-drawer__close"
                        aria-label="Close menu"
                        onClick={closeMenu}
                    >
                        <IoClose size={20} />
                    </button>
                </div>
                <nav className="buyer-nav-drawer__nav">
                    <DrawerLink
                        href={signedIn ? "/user-profile" : "/orders"}
                        label={signedIn ? "Account" : "Register / Login"}
                        description={signedIn ? "Order and account" : "Sign in to shop and track orders"}
                        Icon={IoPersonOutline}
                        onNavigate={closeMenu}
                    />
                    <DrawerLink
                        href="/explore"
                        label="Explore"
                        description="Browse shops"
                        Icon={IoCompassOutline}
                        onNavigate={closeMenu}
                    />
                    {signedIn ? (
                        <>
                            <p className="buyer-nav-drawer__section">Activities</p>
                            <DrawerLink
                                href="/activities/orders"
                                label="Orders"
                                description="Track your purchases"
                                Icon={IoReceiptOutline}
                                onNavigate={closeMenu}
                            />
                            <DrawerLink
                                href="/activities/returns"
                                label="Returns"
                                description="Canceled and returned orders"
                                Icon={IoReturnUpBackOutline}
                                onNavigate={closeMenu}
                            />
                            <DrawerLink
                                href="/activities/disputes"
                                label="Disputes"
                                description="Follow up on open issues"
                                Icon={IoAlertCircleOutline}
                                onNavigate={closeMenu}
                            />
                            <DrawerLink
                                href="/cart"
                                label="Cart"
                                description="Vendor carts"
                                Icon={IoCartOutline}
                                onNavigate={closeMenu}
                                badge={cartBadge}
                            />
                            <DrawerLink
                                href="/wallet"
                                label="Wallet"
                                description="Balance, top up and send"
                                Icon={IoWalletOutline}
                                onNavigate={closeMenu}
                            />
                        </>
                    ) : null}
                    <DrawerLink
                        href="/support"
                        label="Support"
                        description="Get help"
                        Icon={IoHeadsetOutline}
                        onNavigate={closeMenu}
                    />
                </nav>
            </aside>
            </>,
            document.body
            ) : null}
        </>
    )
}
