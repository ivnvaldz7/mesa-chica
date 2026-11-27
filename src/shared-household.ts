import { useCallback, useEffect, useRef, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import {
  getEmptyHouseholdState,
  getInitialState,
  persistHouseholdState,
  type HouseholdState,
} from './ledger';
import { cloudEnabled, supabase } from './supabase-client';

export type HouseholdInfo = {
  id: string;
  name: string;
  invite_code: string;
  role: 'owner' | 'member';
  member_name: string;
  member_count: number;
};

export type SharedHousehold = {
  configured: boolean;
  loading: boolean;
  session: Session | null;
  household: HouseholdState;
  householdInfo: HouseholdInfo | null;
  syncStatus: 'local' | 'synced' | 'saving' | 'error';
  error: string;
  signInWithGoogle: () => Promise<void>;
  signOut: () => Promise<void>;
  createHousehold: (name: string) => Promise<void>;
  joinHousehold: (code: string) => Promise<void>;
  updateHousehold: (next: HouseholdState) => void;
};

export function useSharedHousehold(): SharedHousehold {
  const [localHousehold, setLocalHousehold] = useState<HouseholdState>(() => getInitialState());
  const [cloudHousehold, setCloudHousehold] = useState<HouseholdState | null>(null);
  const [householdInfo, setHouseholdInfo] = useState<HouseholdInfo | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(cloudEnabled);
  const [syncStatus, setSyncStatus] = useState<SharedHousehold['syncStatus']>(cloudEnabled ? 'synced' : 'local');
  const [error, setError] = useState('');
  const revisionRef = useRef(0);
  const saveQueue = useRef<Promise<void>>(Promise.resolve());

  useEffect(() => {
    if (!supabase) return;
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession);
      if (!nextSession) {
        setHouseholdInfo(null);
        setCloudHousehold(null);
        setLoading(false);
      }
    });
    supabase.auth.getSession().then(({ data, error: sessionError }) => {
      if (sessionError) setError(sessionError.message);
      setSession((current) => current ?? data.session);
      setLoading(false);
    });
    return () => subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (!supabase || !session?.user.id) return;
    let active = true;
    let channel: ReturnType<typeof supabase.channel> | undefined;
    setLoading(true);
    setError('');

    async function loadHousehold() {
      const { data: infoData, error: infoError } = await supabase!.rpc('my_household');
      if (!active) return;
      if (infoError) {
        setError(infoError.message);
        setLoading(false);
        return;
      }
      if (!infoData) {
        setHouseholdInfo(null);
        setCloudHousehold(null);
        setLoading(false);
        return;
      }
      const info = infoData as HouseholdInfo;
      setHouseholdInfo(info);
      const { data: stateRow, error: stateError } = await supabase!
        .from('household_state')
        .select('state, revision')
        .eq('household_id', info.id)
        .single();
      if (!active) return;
      if (stateError) {
        setError(stateError.message);
        setLoading(false);
        return;
      }
      const remoteState = stateRow.state as HouseholdState;
      revisionRef.current = Number(stateRow.revision);
      setCloudHousehold({ ...remoteState, activeMember: info.member_name });
      channel = supabase!
        .channel(`household-state:${info.id}`)
        .on('postgres_changes', {
          event: 'UPDATE', schema: 'public', table: 'household_state', filter: `household_id=eq.${info.id}`,
        }, (payload) => {
          const row = payload.new as { state?: HouseholdState; revision?: number };
          if (row.state) {
            const nextRevision = Number(row.revision ?? revisionRef.current);
            if (nextRevision <= revisionRef.current) return;
            revisionRef.current = nextRevision;
            setCloudHousehold({ ...row.state, activeMember: info.member_name });
            setSyncStatus((current) => current === 'saving' ? current : 'synced');
          }
        })
        .subscribe((status) => {
          if (!active) return;
          if (status === 'SUBSCRIBED') {
            setSyncStatus((current) => current === 'saving' ? current : 'synced');
          } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
            setSyncStatus('error');
            setError('Se interrumpió la actualización en tiempo real. Los cambios guardados siguen disponibles; revisá tu conexión.');
          }
        });
      setLoading(false);
    }
    void loadHousehold();
    return () => {
      active = false;
      if (channel && supabase) void supabase.removeChannel(channel);
    };
  }, [session?.user.id]);

  const signInWithGoogle = useCallback(async () => {
    if (!supabase) return;
    const { error: signInError } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: new URL(import.meta.env.BASE_URL, window.location.origin).toString() },
    });
    if (signInError) setError(signInError.message);
  }, []);

  const signOut = useCallback(async () => {
    if (!supabase) return;
    const { error: signOutError } = await supabase.auth.signOut();
    if (signOutError) setError(signOutError.message);
  }, []);

  const createHousehold = useCallback(async (name: string) => {
    if (!supabase) return;
    setError('');
    const initialState = getEmptyHouseholdState(name.trim());
    const { data, error: createError } = await supabase.rpc('create_household', {
      p_name: name.trim(), p_state: initialState,
    });
    if (createError) { setError(createError.message); return; }
    const info = data as HouseholdInfo;
    const { data: stateRow, error: stateError } = await supabase
      .from('household_state').select('state, revision').eq('household_id', info.id).single();
    if (stateError) { setError(stateError.message); return; }
    revisionRef.current = Number(stateRow.revision);
    setHouseholdInfo(info);
    setCloudHousehold({ ...(stateRow.state as HouseholdState), activeMember: info.member_name });
    setSyncStatus('synced');
  }, []);

  const joinHousehold = useCallback(async (code: string) => {
    if (!supabase) return;
    setError('');
    const { data, error: joinError } = await supabase.rpc('join_household', { p_invite_code: code.trim() });
    if (joinError) { setError(joinError.message); return; }
    const info = data as HouseholdInfo;
    const { data: stateRow, error: stateError } = await supabase.from('household_state').select('state, revision').eq('household_id', info.id).single();
    if (stateError) { setError(stateError.message); return; }
    revisionRef.current = Number(stateRow.revision);
    setHouseholdInfo(info);
    setCloudHousehold({ ...(stateRow.state as HouseholdState), activeMember: info.member_name });
    setSyncStatus('synced');
  }, []);

  const updateHousehold = useCallback((next: HouseholdState) => {
    if (!cloudEnabled || !supabase || !householdInfo) {
      setLocalHousehold(next);
      persistHouseholdState(next);
      return;
    }
    setCloudHousehold(next);
    setSyncStatus('saving');
    setError('');
    const expectedRevision = revisionRef.current;
    saveQueue.current = saveQueue.current.catch(() => undefined).then(async () => {
      const { data, error: saveError } = await supabase!.rpc('save_household_state', {
        p_household_id: householdInfo.id,
        p_expected_revision: expectedRevision,
        p_state: next,
      });
      if (saveError) {
        setSyncStatus('error');
        setError(saveError.code === '40001'
          ? 'El libro cambió antes de guardar. Se recargó el estado compartido; volvé a aplicar tu último movimiento.'
          : saveError.message);
        const { data: latest } = await supabase!.from('household_state').select('state, revision').eq('household_id', householdInfo.id).single();
        if (latest) {
          revisionRef.current = Number(latest.revision);
          setCloudHousehold({ ...(latest.state as HouseholdState), activeMember: householdInfo.member_name });
        }
        return;
      }
      revisionRef.current = Math.max(revisionRef.current, Number(data));
      setSyncStatus((current) => current === 'error' ? current : 'synced');
    }).catch(async (unexpected: unknown) => {
      setSyncStatus('error');
      setError(unexpected instanceof Error ? `No pudimos guardar: ${unexpected.message}` : 'No pudimos guardar el cambio. Revisá tu conexión.');
      const { data: latest } = await supabase!.from('household_state').select('state, revision').eq('household_id', householdInfo.id).single();
      if (latest) {
        revisionRef.current = Number(latest.revision);
        setCloudHousehold({ ...(latest.state as HouseholdState), activeMember: householdInfo.member_name });
      }
    });
  }, [householdInfo]);

  const household = cloudEnabled && householdInfo && cloudHousehold ? cloudHousehold : localHousehold;
  return {
    configured: cloudEnabled,
    loading,
    session,
    household,
    householdInfo,
    syncStatus,
    error,
    signInWithGoogle,
    signOut,
    createHousehold,
    joinHousehold,
    updateHousehold,
  };
}
