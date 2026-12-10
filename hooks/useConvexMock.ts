import { useQuery as useQueryReal, useMutation as useMutationReal, useConvexAuth as useConvexAuthReal, useConvex as useConvexReal } from 'convex/react';
import { useState, useEffect } from 'react';

function safeJsonParse<T>(raw: string | null, fallback: T): T {
    if (!raw) return fallback;
    try {
        const val = JSON.parse(raw);
        return val !== null && val !== undefined ? val : fallback;
    } catch {
        return fallback;
    }
}

function safeJsonArray<T = any>(raw: string | null): T[] {
    const parsed = safeJsonParse<unknown>(raw, []);
    return Array.isArray(parsed) ? (parsed as T[]) : [];
}

const isTestBypass = () => {
    try {
        if (typeof window !== 'undefined') {
            if (window.location.search.includes('testBypass=true')) {
                try { sessionStorage.setItem('testBypass', 'true'); } catch {}
                return true;
            }
            if (sessionStorage.getItem('testBypass') === 'true') {
                return true;
            }
            if (localStorage.getItem('testBypass') === 'true') {
                localStorage.removeItem('testBypass');
            }
            if (localStorage.getItem('kairon_booth_mode') === 'true') {
                return true;
            }
            return false;
        }
        return false;
    } catch {
        return false;
    }
};

export const getLocalPrograms = () => {
    try {
        const local = localStorage.getItem('kairon_offline_programs') || (isTestBypass() ? localStorage.getItem('test_programs') : null);
        if (local) {
            const parsed = JSON.parse(local);
            if (Array.isArray(parsed)) return parsed;
        }
    } catch {
        // Ignore corrupt local storage
    }
    return [];
};

export const useConvexAuth = () => {
    const isTestMode = isTestBypass();
    const realVal = useConvexAuthReal();
    if (isTestBypass()) {
        return { isAuthenticated: true, isLoading: false };
    }
    return realVal;
};

export const useConvex = () => {
    const isTestMode = isTestBypass();
    const realVal = useConvexReal();
    if (isTestBypass()) {
        return {
            status: () => 'connected'
        };
    }
    return realVal;
};

export const useQuery = (query: any, args: any) => {
    const isTestMode = isTestBypass();
    
    // Call real hook conditionally with "skip" to satisfy React Rules of Hooks
    const realVal = useQueryReal(
        query,
        isTestMode ? "skip" : args
    );

    const [tick, setTick] = useState(0);

    useEffect(() => {
        if (!isTestMode) return;
        
        const handleUpdate = () => {
            setTick(t => t + 1);
        };
        window.addEventListener('storage', handleUpdate);
        window.addEventListener('program_update', handleUpdate);
        window.addEventListener('kairon_booth_mode_changed', handleUpdate);
        window.addEventListener('kairon_event_logs_updated', handleUpdate);
        return () => {
            window.removeEventListener('storage', handleUpdate);
            window.removeEventListener('program_update', handleUpdate);
            window.removeEventListener('kairon_booth_mode_changed', handleUpdate);
            window.removeEventListener('kairon_event_logs_updated', handleUpdate);
        };
    }, [isTestMode]);

    if (!isTestMode) {
        return realVal;
    }

    if (args === 'skip') {
        return undefined;
    }

    let path = '';
    if (typeof query === 'string') {
        path = query;
    } else if (query && typeof query === 'object') {
        const sym = Symbol.for("functionName");
        const val = query[sym];
        if (typeof val === 'string') {
            path = val;
        } else if (typeof query._path === 'string') {
            path = query._path;
        } else if (typeof query.path === 'string') {
            path = query.path;
        }
    }
    if (path.includes('getCurrentUser')) {
        return { id: "local-guest-user", email: "guest@kairon.app", name: "Guest" };
    }
    if (path.includes('getMyMembershipInOrg')) {
        return { role: "admin" };
    }

    if (path.includes('getPrograms')) {
        return getLocalPrograms();
    }
    if (path.includes('getActiveSessions')) {
        const list = getLocalPrograms();
        return list.filter((p: any) => p.status === 'live');
    }
    if (path.includes('getLiveProgram')) {
        const list = getLocalPrograms();
        const live = list.find((p: any) => p.status === 'live');
        return live || null;
    }
    if (path.includes('getProgramById')) {
        const list = getLocalPrograms();
        const idStr = args?.id || '';
        const cleanId = idStr.replace('local-', '');
        const found = list.find((p: any) => p.id === idStr || p.id?.replace('local-', '') === cleanId || p._id === idStr || p.slug === idStr || p.slug === cleanId);
        return found || null;
    }
    if (path.includes('getProgramBySlug')) {
        const local = localStorage.getItem('test_programs');
        const list = local ? JSON.parse(local) : [];
        const slugStr = args?.slug || '';
        const found = list.find((p: any) => p.slug === slugStr || p.id === slugStr || p.id?.replace('local-', '') === slugStr.replace('local-', ''));
        return found || null;
    }
    if (path.includes('getOrganizationById') || path.includes('getMyOrganizations')) {
        const cachedBranding = localStorage.getItem('test_org_branding');
        const branding = cachedBranding ? JSON.parse(cachedBranding) : { logoUrl: "", brandColor: "#0ea5e9", name: "Local Studio Workspace" };
        const org = {
            id: "local-workspace",
            name: branding.name || "Local Studio Workspace",
            slug: "local-workspace",
            logoUrl: branding.logoUrl,
            brandColor: branding.brandColor,
            subscriptionStatus: "pro",
            createdBy: "local-guest-user",
            createdAt: new Date().toISOString()
        };
        return path.includes('getMyOrganizations') ? [org] : org;
    }
    if (path.includes('getAcknowledgements')) {
        const local = localStorage.getItem('test_acknowledgements');
        const list = local ? JSON.parse(local) : [];
        if (args?.programId) {
            const cleanArg = String(args.programId).replace('local-', '');
            return list.filter((a: any) => {
                const cleanA = String(a.programId).replace('local-', '');
                return cleanA === cleanArg;
            });
        }
        return list;
    }
    if (path.includes('listFeedback')) {
        return safeJsonParse(localStorage.getItem('kairon_mock_feedback'), []);
    }
    if (path.includes('getUnreadCount')) {
        const list = safeJsonParse<any[]>(localStorage.getItem('kairon_mock_feedback'), []);
        return list.filter((i) => i.status === 'new').length;
    }
    if (path.includes('listEventLogs')) {
        return safeJsonArray(localStorage.getItem('kairon_offline_event_logs'));
    }
    if (path.includes('getEventLogById')) {
        const list = safeJsonArray(localStorage.getItem('kairon_offline_event_logs'));
        return list.find((l) => l.id === args?.id || l._id === args?.id) || null;
    }
    if (path.includes('getPublicEventLogBySlug')) {
        const list = safeJsonArray(localStorage.getItem('kairon_offline_event_logs'));
        const found = list.find((l) => l.isPublicReport && (l.shareSlug === args?.slug || l.id === args?.slug));
        return found ? { ...found, organizationName: 'Local Studio Workspace' } : null;
    }
    return null;
};

export const useMutation = (mutation: any) => {
    const isTestMode = isTestBypass();
    const realMutate = useMutationReal(mutation);
    if (!isTestMode) {
        return realMutate;
    }
    return async (args: any) => {
        console.log('Mock mutation called with args:', args);
        let path = '';
        if (typeof mutation === 'string') {
            path = mutation;
        } else if (mutation && typeof mutation === 'object') {
            const sym = Symbol.for("functionName");
            path = mutation[sym] || mutation._path || mutation.path || '';
        }
        
        if (path.includes('generateUploadUrl')) {
            return "/mock-upload-url";
        }
        if (path.includes('updateOrganizationBranding')) {
            const cached = localStorage.getItem('test_org_branding');
            const existing = cached ? JSON.parse(cached) : {};
            localStorage.setItem('test_org_branding', JSON.stringify({
                ...existing,
                logoUrl: args.logoUrl,
                brandColor: args.brandColor,
                ...(args.name ? { name: args.name } : {})
            }));
            window.dispatchEvent(new Event('storage'));
            return { success: true };
        }
        if (path.includes('acknowledgeCue')) {
            const local = localStorage.getItem('test_acknowledgements');
            const list = local ? JSON.parse(local) : [];
            const timestamp = Date.now();
            const existingIdx = list.findIndex((a: any) =>
                String(a.programId).replace('local-', '') === String(args.programId).replace('local-', '') &&
                a.slotId === args.slotId &&
                a.role === args.role
            );
            if (existingIdx >= 0) {
                list[existingIdx].timestamp = timestamp;
            } else {
                list.push({
                    _id: `ack-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
                    programId: args.programId,
                    slotId: args.slotId,
                    role: args.role,
                    timestamp,
                });
            }
            localStorage.setItem('test_acknowledgements', JSON.stringify(list));
            window.dispatchEvent(new Event('storage'));
            window.dispatchEvent(new Event('program_update'));
            return { success: true };
        }
        if (path.includes('updateFeedback')) {
            const list = safeJsonParse<any[]>(localStorage.getItem('kairon_mock_feedback'), []);
            const next = list.map((item) =>
                String(item._id) === String(args.id)
                    ? {
                        ...item,
                        ...(args.status !== undefined ? { status: args.status } : {}),
                        ...(args.ownerNotes !== undefined ? { ownerNotes: args.ownerNotes } : {}),
                    }
                    : item
            );
            localStorage.setItem('kairon_mock_feedback', JSON.stringify(next));
            window.dispatchEvent(new Event('storage'));
            return { success: true };
        }
        if (path.includes('deleteFeedback')) {
            const list = safeJsonParse<any[]>(localStorage.getItem('kairon_mock_feedback'), []);
            const next = list.filter((item) => String(item._id) !== String(args.id));
            localStorage.setItem('kairon_mock_feedback', JSON.stringify(next));
            window.dispatchEvent(new Event('storage'));
            return { success: true };
        }
        if (path.includes('startEventLog')) {
            const list = safeJsonArray(localStorage.getItem('kairon_offline_event_logs'));
            const now = Date.now();
            const id = `local-log-${now}-${Math.random().toString(36).slice(2, 6)}`;
            const title = (args.title || '').trim() || `Event Log — ${new Date(now).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}`;
            const slug = `${title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 32)}-${Math.random().toString(36).slice(2, 6)}`;
            const created = {
                id,
                organizationId: args.organizationId || 'local-workspace',
                title,
                subtitle: args.subtitle || '',
                date: args.date || new Date(now).toISOString().slice(0, 10),
                status: 'logging',
                startedAt: now,
                endedAt: null,
                pausedAt: null,
                totalPausedMs: 0,
                slots: [
                    {
                        id: args.firstSlotId || `log-slot-${now}-1`,
                        title: 'Segment 1',
                        speaker: '',
                        category: 'Talk',
                        notes: '',
                        startedAt: now,
                        endedAt: null,
                        pausedMs: 0,
                        durationSeconds: 0,
                    },
                ],
                lastSplitAt: now,
                lastSplitBy: args.startedByName,
                shareSlug: slug,
                isPublicReport: false,
                createdAt: now,
                updatedAt: now,
            };
            localStorage.setItem('kairon_offline_event_logs', JSON.stringify([created, ...list]));
            window.dispatchEvent(new Event('kairon_event_logs_updated'));
            return { id };
        }
        if (path.includes('saveEventLogState')) {
            const list = safeJsonArray(localStorage.getItem('kairon_offline_event_logs'));
            const next = list.map((item) =>
                item.id === args.id || item._id === args.id
                    ? { ...item, ...args, updatedAt: Date.now() }
                    : item
            );
            localStorage.setItem('kairon_offline_event_logs', JSON.stringify(next));
            window.dispatchEvent(new Event('kairon_event_logs_updated'));
            return { success: true };
        }
        if (path.includes('deleteEventLog')) {
            const list = safeJsonArray(localStorage.getItem('kairon_offline_event_logs'));
            const next = list.filter((item) => item.id !== args.id && item._id !== args.id);
            localStorage.setItem('kairon_offline_event_logs', JSON.stringify(next));
            window.dispatchEvent(new Event('kairon_event_logs_updated'));
            return { success: true };
        }
        return {};
    };
};
