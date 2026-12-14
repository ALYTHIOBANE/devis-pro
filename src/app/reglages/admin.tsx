import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, RefreshControl, ScrollView, View } from 'react-native';

import { Button, Card, Field, Row, Txt } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import {
  isBlocked,
  loadOverview,
  loadUsers,
  setBlocked,
  useIsAdmin,
  type AdminOverview,
  type AdminUser,
} from '@/lib/admin';
import { formatDate } from '@/lib/money';

const COUNTRY_LABELS: Record<string, string> = { SN: 'Sénégal', FR: 'France' };
const errMsg = (e: unknown) => (e instanceof Error ? e.message : 'Erreur inconnue');

function Kpi({ label, value, hint }: { label: string; value: number | string; hint?: string }) {
  return (
    <Card style={{ flex: 1, minWidth: 140 }}>
      <Txt variant="small">{label}</Txt>
      <Txt variant="title">{value}</Txt>
      {hint ? <Txt variant="small">{hint}</Txt> : null}
    </Card>
  );
}

/** Console éditeur : chiffres clés et gestion des comptes (réservée aux administrateurs). */
export default function AdminScreen() {
  const t = useTheme();
  const admin = useIsAdmin();
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  // Les mises à jour d'état se font dans les rappels de la promesse (jamais pendant l'effet lui-même).
  const fetchAll = useCallback(
    (q: string) =>
      Promise.all([loadOverview(), loadUsers(q)])
        .then(([o, list]) => {
          setOverview(o);
          setUsers(list);
          setHasMore(list.length === 50);
          setError('');
        })
        .catch((e) => setError(errMsg(e)))
        .finally(() => setLoading(false)),
    [],
  );

  const load = (q: string) => {
    setLoading(true);
    return fetchAll(q);
  };

  useEffect(() => {
    if (admin) void fetchAll(query);
  }, [admin, query, fetchAll]);

  if (!admin) {
    return (
      <ScrollView contentContainerStyle={{ padding: Spacing.three }}>
        <Txt variant="muted">Cette page est réservée à l’administrateur de Devis Pro.</Txt>
      </ScrollView>
    );
  }

  const more = async () => {
    setLoading(true);
    try {
      const list = await loadUsers(query, users.length);
      setUsers((u) => [...u, ...list]);
      setHasMore(list.length === 50);
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setLoading(false);
    }
  };

  const toggle = (u: AdminUser) => {
    const blocked = isBlocked(u);
    const who = u.company || u.email;
    Alert.alert(
      blocked ? 'Débloquer ce compte ?' : 'Bloquer ce compte ?',
      blocked
        ? `${who} pourra de nouveau se connecter et synchroniser ses données.`
        : `${who} ne pourra plus se connecter ni synchroniser (ses appareils sont déconnectés dans l’heure). Ses données sont conservées.`,
      [
        { text: 'Annuler', style: 'cancel' },
        {
          text: blocked ? 'Débloquer' : 'Bloquer',
          style: blocked ? 'default' : 'destructive',
          onPress: async () => {
            try {
              await setBlocked(u.user_id, !blocked);
              await load(query);
            } catch (e) {
              Alert.alert('Action impossible', errMsg(e));
            }
          },
        },
      ],
    );
  };

  const o = overview;
  return (
    <ScrollView
      contentInsetAdjustmentBehavior="automatic"
      refreshControl={<RefreshControl refreshing={loading} onRefresh={() => load(query)} />}
      contentContainerStyle={{ padding: Spacing.three, gap: Spacing.three }}>
      {error ? <Txt style={{ color: t.danger }}>{error}</Txt> : null}

      {o && (
        <>
          <Txt variant="subtitle">Chiffres clés</Txt>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two }}>
            <Kpi label="Comptes" value={o.users_total} hint={`+${o.users_new_30d} sur 30 jours`} />
            <Kpi label="Actifs (30 j)" value={o.users_active_30d} />
            <Kpi label="Abonnés Pro" value={o.pro_users} hint="déclarés par l’app" />
            <Kpi label="Bloqués" value={o.users_blocked} />
            <Kpi label="Devis (30 j)" value={o.devis_30d} />
            <Kpi label="Factures (30 j)" value={o.factures_30d} />
            <Kpi label="PayDunya reliés" value={o.paydunya_linked} />
            <Kpi label="Facture électronique" value={o.einvoice_active} hint="comptes actifs" />
          </View>
          <Card>
            <Txt variant="strong">Par pays</Txt>
            {Object.entries(o.by_country).map(([c, n]) => (
              <Row key={c}>
                <Txt>{COUNTRY_LABELS[c] ?? c}</Txt>
                <Txt>{n}</Txt>
              </Row>
            ))}
            {Object.keys(o.by_country).length === 0 && <Txt variant="small">Aucun réglage synchronisé.</Txt>}
          </Card>
        </>
      )}

      <Txt variant="subtitle">Comptes</Txt>
      <Field
        label="Rechercher (e-mail ou entreprise)"
        value={search}
        onChangeText={setSearch}
        autoCapitalize="none"
        returnKeyType="search"
        onSubmitEditing={() => setQuery(search.trim())}
      />
      {!o && !error && <ActivityIndicator />}

      {users.map((u) => {
        const blocked = isBlocked(u);
        return (
          <Card key={u.user_id} style={blocked ? { borderWidth: 1, borderColor: t.danger } : undefined}>
            <Row>
              <Txt variant="strong" style={{ flex: 1 }} numberOfLines={1}>
                {u.company || 'Entreprise non renseignée'}
              </Txt>
              <Txt variant="small" style={{ color: u.is_pro ? t.success : t.textSecondary }}>
                {u.is_admin ? 'Admin' : u.is_pro ? 'Pro' : 'Gratuit'}
              </Txt>
            </Row>
            <Txt variant="small" numberOfLines={1}>
              {u.email} · {COUNTRY_LABELS[u.country] ?? u.country}
            </Txt>
            <Txt variant="small">
              Inscrit le {formatDate(u.created_at)}
              {u.last_sign_in_at ? ` · connecté le ${formatDate(u.last_sign_in_at)}` : ''}
            </Txt>
            <Txt variant="small">
              {u.docs} document{u.docs > 1 ? 's' : ''} dont {u.factures} facture{u.factures > 1 ? 's' : ''}
              {u.last_activity ? ` · dernière activité le ${formatDate(u.last_activity)}` : ''}
            </Txt>
            {blocked && <Txt variant="small" style={{ color: t.danger }}>Compte bloqué</Txt>}
            {!u.is_admin && (
              <Button title={blocked ? 'Débloquer' : 'Bloquer'} variant={blocked ? 'secondary' : 'danger'} onPress={() => toggle(u)} />
            )}
          </Card>
        );
      })}
      {users.length === 0 && !loading && <Txt variant="muted">Aucun compte trouvé.</Txt>}
      {hasMore && <Button title="Afficher plus" variant="secondary" onPress={more} disabled={loading} />}
    </ScrollView>
  );
}
