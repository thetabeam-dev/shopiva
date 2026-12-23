"use client";

import React, { useRef, useState } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import Link from "next/link";
import { useDispatch } from "react-redux";

import "../styles/xxl.css";
import "react-phone-number-input/style.css";

// Passport OAuth (temporarily disconnected)
// import gg_svg from "../../../svgs/google-color-svgrepo-com (1).svg";
// import a_svg from "../../../svgs/apple-logo-svgrepo-com.svg";
// import fb_svg from "../../../svgs/facebook-svgrepo-com (1).svg";
import logo_img from "../../../images/Deedyte.png";

import { entrepreneur_overlay_setup } from "../../../reusables/overlay";
import { setNewCookie } from "../../actions/auth-cookies";
import { resolveLoginNavigation } from "../../../reusables/redirectAfterVendorLogin";
import { saveCustomerAccountHint } from "../../../reusables/customerAccountHint";
// import { startPassportOAuth } from "../../../reusables/passportOAuth";
import {
  set_entrepreneur_has_shop,
  set_entrepreneur_shop_details,
  reset_entrepreneur_shop,
} from "../../../redux/entrepreneur/entrepreneur_shop";
import Image from "next/image";

const LOGIN_ENDPOINT = "/api/user/signin";

/** Signup stays role based; login is general and works for every account */
const SIGNUP_LINKS = [
  { role: "entrepreneur", label: "Sign up as a Vendor" },
  { role: "customer", label: "Sign up as a Customer" },
];

function safeNextPath(raw) {
  const next = String(raw || "").trim();
  if (!next.startsWith("/") || next.startsWith("//") || next.startsWith("/auth")) return "";
  return next;
}

export default function AuthLoginPage() {
  const router = useRouter();
  const dispatch = useDispatch();
  const searchParams = useSearchParams();
  const nextPath = safeNextPath(searchParams.get("next"));
  // const oauthError = searchParams.get("oauth_error");

  /** Shop owners go back to where they came from; everyone else lands on the index page. */
  async function applyPostLoginNavigation() {
    const nav = await resolveLoginNavigation({ next: nextPath });
    if (nav.hasShop === true) {
      dispatch(set_entrepreneur_has_shop(true));
      dispatch(set_entrepreneur_shop_details(nav.shop));
    } else {
      dispatch(reset_entrepreneur_shop());
    }
    router.replace(nav.path);
  }
  const [email, setEmail] = useState("");
  const [pwd, setPwd] = useState("");
  const validation = useRef(false);
  const book = useRef({ email: false, pwd: false });

  // Passport OAuth (temporarily disconnected)
  // useEffect(() => {
  //   if (!oauthError) return;
  //   addErrMssg([{ mssg: oauthError }], document.querySelector(".pwd")?.parentElement || document.querySelector(".form-cnt"));
  // }, [oauthError]);
  //
  // function startOAuth(provider) {
  //   try {
  //     entrepreneur_overlay_setup(true, "One Moment Please...");
  //     startPassportOAuth(provider, { role, next: nextPath });
  //   } catch (err) {
  //     console.error("Passport OAuth start error:", err);
  //     entrepreneur_overlay_setup(false, "Try Again...");
  //     addErrMssg(
  //       [{ mssg: err?.message || "Could not start sign-in" }],
  //       document.querySelector(".pwd")?.parentElement || document.querySelector(".form-cnt"),
  //     );
  //   }
  // }

  function addErrMssg(err, pElem) {
    if (!pElem) return;
    const existing = pElem.querySelector(".err-mssg");
    if (existing) existing.remove();
    if (err?.length > 0) {
      const div = document.createElement("div");
      div.className = "err-mssg";
      div.innerHTML = err[0].mssg;
      pElem.append(div);
    }
  }

  function handleLoginError(errorType) {
    if (errorType === "duplicate email") {
      addErrMssg([{ mssg: "Email already exists, please try something else" }], document.querySelector(".email")?.parentElement);
    } else if (errorType === "duplicate phone") {
      addErrMssg([{ mssg: "Phone number already exists" }], document.querySelector(".phone")?.parentElement);
    } else {
      addErrMssg([{ mssg: errorType }], document.querySelector(".pwd")?.parentElement);
    }
  }

  function validateForm() {
    const inputs = [...document.querySelectorAll("input")];
    inputs.forEach((item) => {
      if (item.type === "text" && item.name === "email") {
        const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
        const empty = item.value !== "" ? { bool: true, mssg: "" } : { bool: false, mssg: "Please field cannot be empty." };
        const validEmail = emailRegex.test(item.value) ? { bool: true, mssg: "" } : { bool: false, mssg: "Please enter a valid email address." };
        const errs = [empty, validEmail];
        addErrMssg(errs.filter((e) => e.mssg !== ""), item.parentElement);
        book.current.email = errs.every((e) => e.mssg === "");
      }
      if (item.type === "password" && item.name === "password") {
        const empty = item.value !== "" ? { bool: true, mssg: "" } : { bool: false, mssg: "Please field cannot be empty." };
        const length = item.value.length >= 8 ? { bool: true, mssg: "" } : { bool: false, mssg: "Password must contain at least 8 characters." };
        const errs = [empty, length];
        addErrMssg(errs.filter((e) => e.mssg !== ""), item.parentElement);
        book.current.pwd = errs.every((e) => e.mssg === "");
      }
    });
  }

  function handleLogin(e) {
    try {
      e.target.disabled = true;
      validateForm();
      const allValid = Object.values(book.current).every((v) => v === true);
      validation.current = allValid;
      if (!validation.current) {
        e.target.disabled = false;
        return;
      }
      entrepreneur_overlay_setup(true, "One Moment Please...");

      fetch(LOGIN_ENDPOINT, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password: pwd, provider: "local" }),
      })
        .then(async (result) => {
          const response = await result.json();
          if (response.bool) {
            await setNewCookie(response.cookie);
            saveCustomerAccountHint({ email, name: "" });
            entrepreneur_overlay_setup(false, "One Moment Please...");
            await applyPostLoginNavigation();
          } else {
            handleLoginError(response.data);
            e.target.disabled = false;
            entrepreneur_overlay_setup(false, "Try Again...");
          }
        })
        .catch((err) => {
          console.error("Login error:", err);
          e.target.disabled = false;
          entrepreneur_overlay_setup(false, "Try Again...");
        });
    } catch (error) {
      console.error("Login error:", error);
      e.target.disabled = false;
    }
  }

  return (
    <div className="enetrepreneur-signup-form">
      <div className="form-cnt">
        <section>
          <section style={{ marginLeft: "0px", flexDirection: "row", display: "flex", alignItems: "flex-start" }}>
            <Link href="/" aria-label="DeeDyte home" style={{ display: "inline-flex" }}>
              <Image src={logo_img} style={{ height: "40px", width: "40px", borderRadius: "7px" }} alt="DeeDyte" />
            </Link>
          </section>
          <h1 className="page-h1 page-h1--auth">
            Sign in to DeeDyte
          </h1>
          {/* Passport OAuth (temporarily disconnected)
          <div style={{ display: "flex", width: "auto", gap: "10px", marginTop: 12 }}>
            <button type="button" className="shadow-sm" onClick={() => startOAuth("google")} style={{ padding: "2px 15px", height: "40px", background: "#fff", border: "none", borderRadius: "7px" }}>
              <span><Image src={gg_svg} style={{ height: "20px", width: "20px" }} alt="Google" /></span>
            </button>
            <button type="button" className="shadow-sm" onClick={() => startOAuth("apple")} style={{ padding: "2px 15px", height: "40px", background: "#fff", border: "none", borderRadius: "7px" }}>
              <span><Image src={a_svg} style={{ height: "25px", width: "25px" }} alt="Apple" /></span>
            </button>
            <button type="button" className="shadow-sm" onClick={() => startOAuth("facebook")} style={{ padding: "2px 15px", height: "40px", background: "#fff", border: "none", borderRadius: "7px" }}>
              <span><Image src={fb_svg} style={{ height: "20px", width: "20px" }} alt="Facebook" /></span>
            </button>
          </div>
          */}
        </section>

        <section style={{ height: "auto" }}>
          <div style={{ width: "100%" }}>
            <div className="input-cnt" style={{ display: "flex", flexDirection: "column" }}>
              <label htmlFor="email">Email</label>
              <input className="email" style={{ color: "#000", width: "100%" }} onInput={(e) => setEmail(e.target.value)} type="text" placeholder="Email" name="email" id="email" />
            </div>
            <div className="input-cnt" style={{ display: "flex", flexDirection: "column" }}>
              <label htmlFor="password">Password</label>
              <input style={{ color: "#000", width: "100%" }} onInput={(e) => setPwd(e.target.value)} type="password" placeholder="Password" className="pwd" name="password" id="password" />
            </div>
            <div className="input-cnt" style={{ marginBottom: 4 }}>
              <Link href="/auth/password-recovery/confirm-email" style={{ fontSize: "13px", color: "#00926e" }}>Forgot password?</Link>
            </div>
            <div className="input-cnt">
              <button style={{ borderRadius: "7px", background: "#00926e" }} onClick={handleLogin}>Login</button>
            </div>
          </div>
        </section>

        <section className="other-reg-forms" style={{ height: "auto", flexWrap: "wrap", justifyContent: "flex-start", padding: "8px 0" }}>
          <span style={{ fontSize: "14px", color: "#666", marginRight: "5px" }}>Not registered?</span>
          {SIGNUP_LINKS.map(({ role: signupRole, label }) => (
            <Link key={signupRole} href={`/auth/signup?role=${signupRole}`} style={{ marginLeft: "0", background: "none", border: "none", color: "#00926e", textDecoration: "none", fontSize: "14px" }}>
              {label}
            </Link>
          ))}
        </section>
      </div>
    </div>
  );
}
