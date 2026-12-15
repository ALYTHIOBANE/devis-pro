/**
 * Notifications push : l'artisan est prévenu dès qu'un client signe un devis à distance.
 * L'envoi est fait par la base (trigger SQL + API Expo Push) ; ici on enregistre le téléphone.
 *
 * ⚠️ Les push distantes ne fonctionnent pas dans Expo Go sur Android : utiliser un development build.
 */
import Constants, { ExecutionEnvironment } from 'expo-constants';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import { AndroidImportance } from 'expo-notifications';
import { Platform } from 'react-native';

import { supabase } from './supabase';

export const SIGNATURE_CHANNEL = 'signatures';

let registeredToken: string | null = null;

function projectId(): string | undefined {
  return Constants.expoConfig?.extra?.eas?.projectId ?? Constants.easConfig?.projectId;
}

export function pushSupported() {
  return Platform.OS !== 'web' && Device.isDevice && !!projectId() && !!supabase;
}

let configured = false;

/** À appeler une fois au démarrage. */
export async function configureNotifications() {
  if (configured || Platform.OS === 'web') return;
  configured = true;
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
    }),
  });
  // Expo Go sur Android n'a plus les notifications push (SDK 53+) : le canal y est inutile
  // et sa création peut échouer côté natif.
  if (Platform.OS === 'android' && !isExpoGo()) {
    // Le canal doit exister avant la demande de jeton (sinon pas d'invite sur Android 13+).
    try {
      await Notifications.setNotificationChannelAsync(SIGNATURE_CHANNEL, {
        name: 'Signatures de devis',
        importance: AndroidImportance.HIGH,
        vibrationPattern: [0, 250, 250, 250],
      });
    } catch (e) {
      console.warn('[notifications] création du canal impossible', e);
    }
  }
}

function isExpoGo() {
  return Constants.executionEnvironment === ExecutionEnvironment.StoreClient;
}

export type PushPermission = 'granted' | 'denied' | 'undetermined' | 'unsupported';

export async function getPushPermission(): Promise<PushPermission> {
  if (!pushSupported()) return 'unsupported';
  const { status } = await Notifications.getPermissionsAsync();
  return status === 'granted' ? 'granted' : status === 'denied' ? 'denied' : 'undetermined';
}

/**
 * Active les notifications pour le compte connecté.
 * ask = false : enregistre seulement si l'autorisation est déjà accordée (au démarrage).
 * ask = true : affiche la demande d'autorisation du système si nécessaire.
 */
export async function enablePush({ ask }: { ask: boolean }): Promise<boolean> {
  if (!pushSupported() || !supabase) return false;
  try {
    await configureNotifications();
    let { status } = await Notifications.getPermissionsAsync();
    if (status !== 'granted' && ask) {
      ({ status } = await Notifications.requestPermissionsAsync());
    }
    if (status !== 'granted') return false;

    const { data: token } = await Notifications.getExpoPushTokenAsync({ projectId: projectId() });
    const { error } = await supabase.rpc('register_push_token', {
      p_token: token,
      p_platform: Platform.OS,
    });
    if (error) throw error;
    registeredToken = token;
    return true;
  } catch (e) {
    console.warn('[notifications] activation impossible', e);
    return false;
  }
}

/** Retire ce téléphone du compte (à appeler AVANT la déconnexion, tant que la session est valide). */
export async function unregisterPush() {
  if (!supabase || !registeredToken) return;
  try {
    await supabase.from('push_tokens').delete().eq('token', registeredToken);
  } catch (e) {
    console.warn('[notifications] désinscription impossible', e);
  }
  registeredToken = null;
}
