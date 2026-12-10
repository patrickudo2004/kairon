import React from 'react';
import { Page, Text, View, Document, StyleSheet, Image } from '@react-pdf/renderer';
import { EventLog } from '../types';
import {
  EventLogStats,
  formatHumanDuration,
  formatStopwatch,
  formatWallClock,
} from '../services/eventLogService';

const styles = StyleSheet.create({
  page: {
    padding: 30,
    paddingBottom: 46,
    fontFamily: 'Helvetica',
    backgroundColor: '#ffffff',
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    borderBottomWidth: 1,
    borderBottomColor: '#e2e8f0',
    paddingBottom: 16,
    marginBottom: 18,
  },
  badge: {
    fontSize: 7,
    fontWeight: 700,
    color: '#0369a1',
    textTransform: 'uppercase',
    letterSpacing: 1.2,
    marginBottom: 4,
  },
  title: {
    fontSize: 20,
    fontWeight: 700,
    color: '#0f172a',
  },
  subtitle: {
    fontSize: 9,
    color: '#64748b',
    marginTop: 4,
  },
  logo: {
    width: 36,
    height: 36,
    objectFit: 'contain',
  },
  kpiRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 18,
  },
  kpiCard: {
    width: '23.5%',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    borderRadius: 6,
    padding: 10,
    backgroundColor: '#f8fafc',
  },
  kpiLabel: {
    fontSize: 7,
    fontWeight: 700,
    color: '#64748b',
    textTransform: 'uppercase',
    marginBottom: 4,
  },
  kpiValue: {
    fontSize: 14,
    fontWeight: 700,
    color: '#0f172a',
  },
  kpiSub: {
    fontSize: 7,
    color: '#64748b',
    marginTop: 2,
  },
  sectionTitle: {
    fontSize: 9,
    fontWeight: 700,
    color: '#334155',
    textTransform: 'uppercase',
    letterSpacing: 0.8,
    marginBottom: 8,
    marginTop: 6,
  },
  catContainer: {
    borderWidth: 1,
    borderColor: '#e2e8f0',
    borderRadius: 6,
    padding: 10,
    marginBottom: 16,
  },
  catRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 5,
  },
  catName: {
    fontSize: 8.5,
    fontWeight: 700,
    color: '#1e293b',
    width: '26%',
  },
  catBarTrack: {
    width: '50%',
    height: 6,
    backgroundColor: '#e2e8f0',
    borderRadius: 3,
    overflow: 'hidden',
  },
  catBarFill: {
    height: 6,
    backgroundColor: '#0284c7',
    borderRadius: 3,
  },
  catMeta: {
    fontSize: 8,
    color: '#475569',
    width: '22%',
    textAlign: 'right',
  },
  table: {
    borderWidth: 1,
    borderColor: '#e2e8f0',
    borderRadius: 6,
  },
  tableHeader: {
    flexDirection: 'row',
    backgroundColor: '#f1f5f9',
    borderBottomWidth: 1,
    borderBottomColor: '#e2e8f0',
    paddingVertical: 7,
    paddingHorizontal: 6,
  },
  tableRow: {
    flexDirection: 'row',
    borderBottomWidth: 1,
    borderBottomColor: '#f1f5f9',
    paddingVertical: 6,
    paddingHorizontal: 6,
  },
  th: {
    fontSize: 7.5,
    fontWeight: 700,
    color: '#475569',
    textTransform: 'uppercase',
  },
  td: {
    fontSize: 8.5,
    color: '#0f172a',
  },
  tdMuted: {
    fontSize: 7.5,
    color: '#64748b',
    marginTop: 2,
  },
  footer: {
    position: 'absolute',
    bottom: 18,
    left: 30,
    right: 30,
    flexDirection: 'row',
    justifyContent: 'space-between',
    borderTopWidth: 1,
    borderTopColor: '#e2e8f0',
    paddingTop: 8,
    fontSize: 7.5,
    color: '#94a3b8',
  },
});

interface EventLogReportPDFProps {
  log: EventLog;
  stats: EventLogStats;
  orgName?: string;
  logoUrl?: string;
}

const EventLogReportPDF: React.FC<EventLogReportPDFProps> = ({
  log,
  stats,
  orgName = 'Kairon Studio',
  logoUrl,
}) => {
  const safeLogo = logoUrl && /^data:image\/(png|jpeg|jpg);base64,/i.test(logoUrl) ? logoUrl : undefined;
  return (
  <Document title={`${log.title} — As-Run Timing Report`}>
    <Page size="A4" style={styles.page}>
      <View style={styles.header} fixed>
        <View style={{ flex: 1 }}>
          <Text style={styles.badge}>AS-RUN EVENT LOG TIMING REPORT &bull; {orgName}</Text>
          <Text style={styles.title}>{log.title}</Text>
          <Text style={styles.subtitle}>
            {log.date} &bull; {formatWallClock(log.startedAt)} - {formatWallClock(log.endedAt)}
            {log.subtitle ? ` • ${log.subtitle}` : ''}
          </Text>
        </View>
        {safeLogo ? <Image src={safeLogo} style={styles.logo} /> : null}
      </View>

      <View style={styles.kpiRow}>
        <View style={styles.kpiCard}>
          <Text style={styles.kpiLabel}>Total Runtime</Text>
          <Text style={styles.kpiValue}>{formatHumanDuration(stats.totalSeconds)}</Text>
          <Text style={styles.kpiSub}>{formatStopwatch(stats.totalSeconds)}</Text>
        </View>
        <View style={styles.kpiCard}>
          <Text style={styles.kpiLabel}>Clock Span</Text>
          <Text style={styles.kpiValue}>{formatWallClock(log.startedAt)}</Text>
          <Text style={styles.kpiSub}>Ended {formatWallClock(log.endedAt)}</Text>
        </View>
        <View style={styles.kpiCard}>
          <Text style={styles.kpiLabel}>Segments Logged</Text>
          <Text style={styles.kpiValue}>{stats.slotCount}</Text>
          <Text style={styles.kpiSub}>Avg {formatHumanDuration(stats.averageSeconds)}</Text>
        </View>
        <View style={styles.kpiCard}>
          <Text style={styles.kpiLabel}>Longest Segment</Text>
          <Text style={styles.kpiValue}>
            {stats.longestSlot ? formatHumanDuration(stats.longestSlot.effectiveDurationSeconds) : '—'}
          </Text>
          <Text style={styles.kpiSub}>
            {stats.longestSlot ? stats.longestSlot.title.slice(0, 24) : ''}
          </Text>
        </View>
      </View>

      {stats.categoryBreakdown.length > 0 && (
        <>
          <Text style={styles.sectionTitle}>Time Distribution by Category</Text>
          <View style={styles.catContainer}>
            {stats.categoryBreakdown.map((cat) => (
              <View key={cat.category} style={styles.catRow}>
                <Text style={styles.catName}>
                  {cat.category} ({cat.count})
                </Text>
                <View style={styles.catBarTrack}>
                  <View style={[styles.catBarFill, { width: `${Math.max(3, cat.percent)}%` }]} />
                </View>
                <Text style={styles.catMeta}>
                  {formatHumanDuration(cat.totalSeconds)} ({cat.percent}%)
                </Text>
              </View>
            ))}
          </View>
        </>
      )}

      <Text style={styles.sectionTitle}>Timestamped As-Run Segment Breakdown</Text>
      <View style={styles.table}>
        <View style={styles.tableHeader} fixed>
          <Text style={[styles.th, { width: '6%' }]}>#</Text>
          <Text style={[styles.th, { width: '16%' }]}>Clock</Text>
          <Text style={[styles.th, { width: '11%' }]}>Offset</Text>
          <Text style={[styles.th, { width: '12%' }]}>Duration</Text>
          <Text style={[styles.th, { width: '31%' }]}>Segment &amp; Notes</Text>
          <Text style={[styles.th, { width: '14%' }]}>Speaker</Text>
          <Text style={[styles.th, { width: '10%' }]}>Tag</Text>
        </View>
        {stats.computedSlots.map((slot) => (
          <View key={slot.id} style={styles.tableRow} wrap={false}>
            <Text style={[styles.td, { width: '6%' }]}>{slot.index}</Text>
            <Text style={[styles.td, { width: '16%' }]}>
              {slot.clockStart}–{slot.clockEnd}
            </Text>
            <Text style={[styles.td, { width: '11%' }]}>{formatStopwatch(slot.offsetSeconds)}</Text>
            <Text style={[styles.td, { width: '12%', fontWeight: 700 }]}>
              {formatStopwatch(slot.effectiveDurationSeconds)}
            </Text>
            <View style={{ width: '31%', paddingRight: 4 }}>
              <Text style={[styles.td, { fontWeight: 700 }]}>{slot.title}</Text>
              {slot.notes ? <Text style={styles.tdMuted}>{slot.notes}</Text> : null}
            </View>
            <Text style={[styles.td, { width: '14%' }]}>{slot.speaker || '—'}</Text>
            <Text style={[styles.td, { width: '10%' }]}>{slot.category || 'Talk'}</Text>
          </View>
        ))}
      </View>

      <View style={styles.footer} fixed>
        <Text>Logged with Kairon Studio - As-Run Event Logger</Text>
        <Text render={({ pageNumber, totalPages }) => `Page ${pageNumber} of ${totalPages}`} />
      </View>
    </Page>
  </Document>
  );
};

export default EventLogReportPDF;
