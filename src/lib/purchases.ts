import Constants, { ExecutionEnvironment } from 'expo-constants';
import { Platform } from 'react-native';
import Purchases, { type CustomerInfo, type PurchasesPackage } from 'react-native-purchases';

import { setPro } from './store';

/** Identifiant de l'entitlement créé dans le tableau de bord RevenueCat. */
export const ENTITLEMENT_ID = 'pro';

const isExpoGo = Constants.executionEnvironment === ExecutionEnvironment.StoreClient;

/**
 * Clés publiques RevenueCat (dans .env, voir .env.example).
 * Dans Expo Go, seule la clé « Test Store » fonctionne : les achats y sont simulés.
 */
function apiKey(): string | undefined {
  if (isExpoGo) return process.env.EXPO_PUBLIC_RC_TEST_KEY;
  if (Platform.OS === 'ios') return process.env.EXPO_PUBLIC_RC_IOS_KEY;
  if (Platform.OS === 'android') return process.env.EXPO_PUBLIC_RC_ANDROID_KEY;
  return undefined;
}

let configured = false;

export function purchasesEnabled() {
  return configured;
}

function applyCustomerInfo(info: CustomerInfo) {
  const isPro = info.entitlements.active[ENTITLEMENT_ID] !== undefined;
  setPro(isPro);
  return isPro;
}

/** À appeler une seule fois au démarrage de l'app. */
export async function initPurchases() {
  if (configured) return true;
  const key = apiKey();
  if (!key) {
    if (__DEV__) console.warn('[achats] Aucune clé RevenueCat : abonnement simulé en local.');
    return false;
  }
  try {
    if (__DEV__) Purchases.setLogLevel(Purchases.LOG_LEVEL.WARN);
    Purchases.configure({ apiKey: key });
    configured = true;
    Purchases.addCustomerInfoUpdateListener(applyCustomerInfo);
    applyCustomerInfo(await Purchases.getCustomerInfo());
    return true;
  } catch (e) {
    console.warn('[achats] Initialisation impossible', e);
    return configured;
  }
}

/** Lie l'abonnement au compte : il suit l'utilisateur sur tous ses appareils. */
export async function identifyPurchases(userId: string) {
  if (!configured) return;
  try {
    const { customerInfo } = await Purchases.logIn(userId);
    applyCustomerInfo(customerInfo);
  } catch (e) {
    console.warn('[achats] logIn impossible', e);
  }
}

export async function logOutPurchases() {
  if (!configured) return;
  try {
    if (await Purchases.isAnonymous()) return;
    applyCustomerInfo(await Purchases.logOut());
  } catch (e) {
    console.warn('[achats] logOut impossible', e);
  }
}

export async function getPackages(): Promise<PurchasesPackage[]> {
  if (!configured) return [];
  const offerings = await Purchases.getOfferings();
  return offerings.current?.availablePackages ?? [];
}

export type PurchaseResult = 'success' | 'cancelled' | 'error';

export async function buy(pkg: PurchasesPackage): Promise<PurchaseResult> {
  try {
    const { customerInfo } = await Purchases.purchasePackage(pkg);
    return applyCustomerInfo(customerInfo) ? 'success' : 'error';
  } catch (e) {
    if ((e as { userCancelled?: boolean }).userCancelled) return 'cancelled';
    console.warn('[achats] Achat impossible', e);
    return 'error';
  }
}

/** Retourne true si un abonnement actif a été retrouvé. */
export async function restore(): Promise<boolean> {
  if (!configured) return false;
  return applyCustomerInfo(await Purchases.restorePurchases());
}

export const MANAGE_SUBSCRIPTIONS_URL = Platform.select({
  ios: 'https://apps.apple.com/account/subscriptions',
  android: 'https://play.google.com/store/account/subscriptions',
  default: undefined,
});
