import * as Notifications from 'expo-notifications';
import { router } from 'expo-router';
import { useEffect } from 'react';
import { Platform } from 'react-native';

import { configureNotifications } from '@/lib/push';
import { syncNow } from '@/lib/sync';

function docIdOf(data: Record<string, unknown> | undefined): string | null {
  const ours = data?.type === 'devis_signed' || data?.type === 'payment_declared' || data?.type === 'payment_completed' || data?.type === 'einvoice_state';
  return ours && typeof data?.docId === 'string' ? data.docId : null;
}

/**
 * - Notification reçue (app ouverte) : on synchronise pour récupérer la signature.
 * - Notification touchée : on synchronise et on ouvre le devis concerné,
 *   y compris quand l'app était fermée (dernière réponse au démarrage).
 */
export function useNotificationRouting() {
  useEffect(() => {
    if (Platform.OS === 'web') return;
    configureNotifications().catch((e) => console.warn('[notifications] configuration impossible', e));

    const open = (response: Notifications.NotificationResponse | null) => {
      const data = response?.notification.request.content.data;
      if (data?.type === 'received_invoice' && Number.isInteger(data.invoiceId)) {
        void syncNow();
        router.navigate(`/documents/fournisseurs/${data.invoiceId}`);
        return;
      }
      const docId = docIdOf(data);
      if (!docId) return;
      void syncNow();
      router.navigate(`/documents/${docId}`);
    };

    const last = Notifications.getLastNotificationResponse();
    if (last) {
      open(last);
      Notifications.clearLastNotificationResponse();
    }

    const received = Notifications.addNotificationReceivedListener((n) => {
      if (docIdOf(n.request.content.data) || n.request.content.data?.type === 'received_invoice') void syncNow();
    });
    const tapped = Notifications.addNotificationResponseReceivedListener(open);
    return () => {
      received.remove();
      tapped.remove();
    };
  }, []);
}
