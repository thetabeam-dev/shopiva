"use client";

import { useEffect, useRef } from "react";
import {
  createEmbeddedSignupCoordinator,
  isMetaPublicConfigReady,
  launchEmbeddedSignup,
  loadFacebookSDK,
} from "../../../lib/integrations/whatsapp";

/**
 * Loads Meta SDK, listens for Embedded Signup v4 events, exposes launch via registerLaunch.
 */
export default function MetaEmbeddedSignup({
  enabled,
  onSdkReady,
  onSdkError,
  onFlowEvent,
  onReadyToSubmit,
  onLoginDismissed,
  registerLaunch,
}) {
  const callbacksRef = useRef({
    onSdkReady,
    onSdkError,
    onFlowEvent,
    onReadyToSubmit,
    onLoginDismissed,
  });

  useEffect(() => {
    callbacksRef.current = {
      onSdkReady,
      onSdkError,
      onFlowEvent,
      onReadyToSubmit,
      onLoginDismissed,
    };
  });

  useEffect(() => {
    if (!enabled) return;

    if (!isMetaPublicConfigReady()) {
      callbacksRef.current.onSdkError?.(
        "WhatsApp connection is not configured yet. Please try again later.",
      );
      return undefined;
    }

    let cancelled = false;
    const coordinator = createEmbeddedSignupCoordinator({
      onEvent: (event) => callbacksRef.current.onFlowEvent?.(event),
      onReadyToSubmit: (payload) =>
        callbacksRef.current.onReadyToSubmit?.(payload),
    });
    coordinator.start();

    loadFacebookSDK()
      .then(() => {
        if (!cancelled) callbacksRef.current.onSdkReady?.();
      })
      .catch(() => {
        if (!cancelled) {
          callbacksRef.current.onSdkError?.(
            "Could not load Meta authorization. Check your connection and try again.",
          );
        }
      });

    const launch = () => {
      try {
        coordinator.reset();
        launchEmbeddedSignup((response) => {
          const code = response?.authResponse?.code;
          if (code) {
            coordinator.setAuthorizationCode(code);
            return;
          }
          callbacksRef.current.onLoginDismissed?.();
        });
      } catch {
        callbacksRef.current.onSdkError?.(
          "Could not open Meta authorization. Please try again.",
        );
      }
    };

    registerLaunch?.(launch);

    return () => {
      cancelled = true;
      coordinator.stop();
      registerLaunch?.(() => undefined);
    };
  }, [enabled, registerLaunch]);

  return null;
}
