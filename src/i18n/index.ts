import React, { createContext, useContext, useMemo } from "react";
import { en, type TranslationDict } from "./en";
import { zhCN } from "./zh-CN";

type NestedKeys<T, Prefix extends string = ""> = {
  [K in keyof T & string]: T[K] extends string
    ? `${Prefix}${K}`
    : T[K] extends Record<string, unknown>
      ? NestedKeys<T[K], `${Prefix}${K}.`>
      : never;
}[keyof T & string];

export type TranslationKey = NestedKeys<TranslationDict>;

export function dictionary(locale: string) {
  return locale === "zh-CN" ? zhCN : en;
}

// Only the language code is cached. The recovery screen must stay available
// even if the workspace, IPC bridge or storage module fails to load.
const languageKey = "petaldeck.locale";
export function startupLanguage() {
  try { return localStorage.getItem(languageKey) === "zh-CN" ? "zh-CN" : "en"; }
  catch { return "en"; }
}

export function rememberLanguage(locale: string) {
  try { localStorage.setItem(languageKey, locale === "zh-CN" ? "zh-CN" : "en"); }
  catch { /* The workspace configuration remains authoritative. */ }
}

function resolvePath(dict: TranslationDict, key: string): string {
  const parts = key.split(".");
  let current: unknown = dict;
  for (const part of parts) {
    if (current && typeof current === "object" && part in current) {
      current = (current as Record<string, unknown>)[part];
    } else {
      return key;
    }
  }
  return typeof current === "string" ? current : key;
}

export function translate(
  locale: string,
  key: TranslationKey,
  params?: Record<string, string | number>,
): string {
  const value = resolvePath(dictionary(locale), key);
  // Names are literal, even if they contain "$&" or another placeholder.
  return params ? value.replace(/\{(\w+)\}/g, (token, name) =>
    Object.hasOwn(params, name) ? String(params[name]) : token) : value;
}

interface I18nContextValue {
  locale: string;
  t: (key: TranslationKey, params?: Record<string, string | number>) => string;
}

const I18nContext = createContext<I18nContextValue>({
  locale: "en",
  t: (key, params) => translate("en", key, params),
});

export function I18nProvider({
  locale = "en",
  children,
}: {
  locale?: string;
  children: React.ReactNode;
}) {
  locale = locale === "zh-CN" ? locale : "en";
  React.useLayoutEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);
  const value = useMemo<I18nContextValue>(
    () => ({
      locale,
      t: (key, params) => translate(locale, key, params),
    }),
    [locale],
  );

  return React.createElement(I18nContext.Provider, { value }, children);
}

export function useI18n(): I18nContextValue {
  return useContext(I18nContext);
}
