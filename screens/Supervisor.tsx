import { NavigationContainer } from '@react-navigation/native';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';

import { useEffect, useMemo, useState, useRef, useCallback } from 'react';
import { SafeAreaView, View, Text, ScrollView, Pressable, StyleSheet, Platform, Alert, KeyboardAvoidingView } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useAuth } from '../auth/AuthContext';
import { GridHeader } from '../components/grid/GridHeader';
import { GridRow } from '../components/grid/GridRow';
import { getWorkers } from '../repositories/users';
import { fetchWorkerOrdersForDate, fetchPendingSubmissions, fetchSubmissionLines, approveSubmission, updateSubmissionPayments } from '../repositories/submissions';
import DateTimePicker from '@react-native-community/datetimepicker';
import { LabeledInput } from '../components/ui/LabeledInput';

const DEFAULT_SKUS: string[] = [
  'LARGE 350', 'ECO 800', 'HALF 150', 'POP 500', 'BR 400', 'FRT 200', 'H ATTA 200', 'MD 200', 'MG 400', 'VV 450', 'VV 250', 'H SLICE 450', '600 GM', 'BR200', 'MG200', 'VV350', 'AT400', 'BUN70', 'AK', 'MK', 'BUR200', 'BUR190', 'PAV250', 'GAP300', 'B.BRW250', 'V450', 'CHD50', 'MP150', 'M BUN', 'SLICE', "D'nt Worry", 'FINGER', 'TOAST', 'C.ROLL'
];

type Line = {
  name: string;
  jali?: number;
  jaliQua?: number;
  totalQua?: number;
  previousQua?: number;
};

const PRICING_COLUMNS = [
  { key: 'sr', title: 'SR', width: 40, align: 'right' as const, editable: false },
  { key: 'name', title: 'SKU', width: 80, color: '#8b4513', fontWeight: 'bold' as const, backgroundColor: '#f5f5dc' },
  { key: 'jali', title: 'TRAY', width: 50, align: 'right' as const, keyboard: 'numeric' as const, color: '#b8860b', fontWeight: 'bold' as const, backgroundColor: '#fffacd' },
  { key: 'jaliQua', title: 'TRAY QTY', width: 60, align: 'right' as const, keyboard: 'numeric' as const },
  { key: 'previousQua', title: 'PREV', width: 50, align: 'right' as const, keyboard: 'numeric' as const, color: '#dc2626', fontWeight: 'bold' as const, backgroundColor: '#fef2f2' },
  { key: 'totalQua', title: 'TOTAL', width: 50, align: 'right' as const, editable: false, color: '#059669', fontWeight: 'bold' as const, backgroundColor: '#f0fdf4' },
];

// Helper function to get day of week
const getDayOfWeek = (date: Date): string => {
  const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  return days[date.getDay()];
};

function SupMain() {
  const { logout } = useAuth();

  const [forDate] = useState<string>(() => new Date().toISOString().slice(0, 10));
  const [hideTrayQua, setHideTrayQua] = useState<boolean>(false);

  // Master Table State
  const [workers, setWorkers] = useState<Array<{ id: number; label: string }>>([]);
  const [masterData, setMasterData] = useState<Record<number, Record<string, { sku: number; mr: number; id: number; submission_id: number }>>>({});
  const [dynamicColumns, setDynamicColumns] = useState<any[]>([]);

  useEffect(() => {
    (async () => {
      const { getWorkers } = await import('../repositories/users');
      const w = await getWorkers();
      setWorkers(w);

      // Create dynamic columns
      const skuCols: any[] = [];
      const mrCols: any[] = [];
      for (const worker of w) {
        skuCols.push({
          key: `w_${worker.id}_sku`,
          title: `${worker.label.toUpperCase()}\nSKU`,
          width: 90,
          align: 'right',
          keyboard: 'numeric',
          workerId: worker.id,
          field: 'sku'
        });
        mrCols.push({
          key: `w_${worker.id}_mr`,
          title: `${worker.label.toUpperCase()}\nMR`,
          width: 90,
          align: 'right',
          keyboard: 'numeric',
          workerId: worker.id,
          field: 'mr',
          backgroundColor: '#fff0f0'
        });
      }
      // Add Total and Remark columns for SKU section
      skuCols.push({
        key: 'sku_total',
        title: 'TOTAL',
        width: 80,
        align: 'right',
        editable: false,
        fontWeight: 'bold',
        backgroundColor: '#f0fdf4'
      });
      skuCols.push({
        key: 'sku_remark',
        title: 'REMARK',
        width: 80,
        align: 'right',
        editable: false,
        colorKey: 'sku_remarkColor',
        fontWeight: 'bold'
      });

      // Add spacer before MR section
      const midSpacer = { key: 'spacer_mid', title: '', width: 40, editable: false, backgroundColor: '#f1f5f9' };

      // Add SKU reference column before MR section
      const skuRefCol = {
        key: 'sku_ref',
        title: 'SKU',
        width: 80,
        editable: false,
        color: '#8b4513',
        fontWeight: 'bold',
        backgroundColor: '#f5f5dc'
      };

      // Add Total column for MR section
      mrCols.push({
        key: 'mr_total',
        title: 'TOTAL',
        width: 80,
        align: 'right',
        editable: false,
        fontWeight: 'bold',
        backgroundColor: '#fff0f0'
      });

      setDynamicColumns([...skuCols, midSpacer, skuRefCol, ...mrCols]);
    })();
  }, []);

  const fetchMasterData = useCallback(async () => {
    const { fetchMasterTableData } = await import('../repositories/submissions');
    const data = await fetchMasterTableData(forDate);
    setMasterData(data);
  }, [forDate]);

  useEffect(() => {
    void fetchMasterData();
    // Live updates every 5 seconds
    const interval = setInterval(fetchMasterData, 5000);
    return () => clearInterval(interval);
  }, [fetchMasterData]);

  const [rows, setRows] = useState<Line[]>(() => {
    const skuData: Record<string, { jali: number; jaliQua: number }> = {
      'LARGE 350': { jali: 24, jaliQua: 0 },
      'ECO 800': { jali: 15, jaliQua: 0 },
      'HALF 150': { jali: 48, jaliQua: 0 },
      'POP 500': { jali: 20, jaliQua: 0 },
      'BR 400': { jali: 24, jaliQua: 0 },
      'FRT 200': { jali: 35, jaliQua: 0 },
      'H ATTA 200': { jali: 48, jaliQua: 0 },
      'MD 200': { jali: 42, jaliQua: 0 },
      'MG 400': { jali: 24, jaliQua: 0 },
      'WW 450': { jali: 24, jaliQua: 0 },
      'WW 250': { jali: 24, jaliQua: 0 },
      'H SLICE 450': { jali: 15, jaliQua: 0 },
      '600 GM': { jali: 14, jaliQua: 0 },
      'BR 200': { jali: 48, jaliQua: 0 },
      'POP 250': { jali: 20, jaliQua: 0 },
      'MG 200': { jali: 24, jaliQua: 0 },
      'ATTA 400': { jali: 24, jaliQua: 0 },
      'BUN 70': { jali: 20, jaliQua: 0 },
      'A.KULCHA': { jali: 9, jaliQua: 0 },
      'M.KULCHA': { jali: 9, jaliQua: 0 },
      'BUR 200': { jali: 6, jaliQua: 0 },
      'BUR 100': { jali: 20, jaliQua: 0 },
      'PAV 250': { jali: 16, jaliQua: 0 },
      'GAR 300': { jali: 12, jaliQua: 0 },
      'BOMB.PAV': { jali: 6, jaliQua: 0 },
      'VAN 50': { jali: 30, jaliQua: 0 },
      'CHO 50': { jali: 30, jaliQua: 0 },
      'M PIZZA 150': { jali: 12, jaliQua: 0 },
      'M BUN': { jali: 1, jaliQua: 0 },
      'SLICE': { jali: 1, jaliQua: 0 },
      "D'nt Worry": { jali: 1, jaliQua: 0 },
      'FINGER': { jali: 1, jaliQua: 0 },
      'TOAST': { jali: 0, jaliQua: 0 },
      'C.ROLL': { jali: 0, jaliQua: 0 }
    };

    return DEFAULT_SKUS.map((name) => {
      const data = skuData[name] || { jali: 0, jaliQua: 0 };
      const totalQua = (0 * data.jali) + 0;
      return {
        name,
        jali: 0,
        jaliQua: data.jali,
        totalQua: totalQua,
        previousQua: 0
      };
    });
  });

  // Partition SKUs into main and extra products
  const mPizzaIndex = DEFAULT_SKUS.findIndex((n) => n === 'M PIZZA 150');
  const mainSkuNames = mPizzaIndex >= 0 ? DEFAULT_SKUS.slice(0, mPizzaIndex + 1) : DEFAULT_SKUS;
  const extraSkuNames = mPizzaIndex >= 0 ? DEFAULT_SKUS.slice(mPizzaIndex + 1) : [];
  const mainRows = rows.filter((r) => mainSkuNames.includes(r.name));
  const extraRows = rows.filter((r) => extraSkuNames.includes(r.name));

  // Filter columns based on hidden state
  const visibleColumns = useMemo(() => {
    const base = PRICING_COLUMNS.filter(col => !(hideTrayQua && col.key === 'jaliQua'));
    const spacer = { key: 'spacer_base', title: '', width: 40, editable: false, backgroundColor: '#f1f5f9' };
    return [...base, spacer, ...dynamicColumns];
  }, [hideTrayQua, dynamicColumns]);

  const [focusedCell, setFocusedCell] = useState<{ rowIndex: number, columnIndex: number } | null>(null);
  const gridRefs = useRef<{ [key: string]: any }>({});
  const mainScrollRef = useRef<ScrollView>(null);
  const extraScrollRef = useRef<ScrollView>(null);
  const isScrolling = useRef<boolean>(false);

  // Synchronized scrolling handlers
  const handleMainScroll = (event: any) => {
    if (isScrolling.current) return;
    const scrollX = event.nativeEvent.contentOffset.x;
    isScrolling.current = true;
    if (extraScrollRef.current) {
      extraScrollRef.current.scrollTo({ x: scrollX, animated: false });
    }
    setTimeout(() => { isScrolling.current = false; }, 50);
  };

  const handleExtraScroll = (event: any) => {
    if (isScrolling.current) return;
    const scrollX = event.nativeEvent.contentOffset.x;
    isScrolling.current = true;
    if (mainScrollRef.current) {
      mainScrollRef.current.scrollTo({ x: scrollX, animated: false });
    }
    setTimeout(() => { isScrolling.current = false; }, 50);
  };

  const handleChange = useCallback((rowIndex: number, key: string, text: string) => {
    setRows((prev) => {
      const next = [...prev];
      const row = { ...next[rowIndex] } as any;
      if (['jali', 'jaliQua', 'previousQua'].includes(key)) {
        row[key] = Number(text) || 0;
      } else {
        row[key] = text;
      }
      row.totalQua = (Number(row.jali) || 0) * (Number(row.jaliQua) || 0) + (Number(row.previousQua) || 0);
      next[rowIndex] = row as Line;

      // Save to database when editable fields change
      if (['jali', 'jaliQua', 'previousQua'].includes(key)) {
        import('../repositories/mainTable').then(({ saveMainTableData }) => {
          saveMainTableData({
            sku_name: row.name,
            jali: Number(row.jali) || 0,
            jali_qua: Number(row.jaliQua) || 0,
            previous_qua: Number(row.previousQua) || 0,
            total_qua: Number(row.totalQua) || 0
          }).catch(console.error);
        });
      }

      return next;
    });
  }, []);

  const handleMasterCellChange = useCallback((rowIndex: number, key: string, text: string) => {
    // Check if it's a dynamic column
    if (key.startsWith('w_')) {
      const colDef = dynamicColumns.find(c => c.key === key);
      if (!colDef) return;

      const rowName = rows[rowIndex]?.name;
      if (!rowName) return;

      const val = Number(text) || 0;
      const userId = colDef.workerId;
      const field = colDef.field as 'sku' | 'mr';

      // Optimistic update
      setMasterData(prev => {
        const userRec = prev[userId] || {};
        const skuline = userRec[rowName] || { sku: 0, mr: 0, id: 0, submission_id: 0 };
        return {
          ...prev,
          [userId]: {
            ...userRec,
            [rowName]: { ...skuline, [field]: val }
          }
        };
      });

      // Call backend API
      const currentData = masterData[userId]?.[rowName];
      if (currentData && currentData.submission_id) {
        import('../repositories/submissions').then(({ updateSubmissionLineCell }) => {
          updateSubmissionLineCell(currentData.submission_id, rowName, field, val).catch(err => {
            console.error("Failed to update master cell", err);
            Alert.alert("Error", "Failed to save cell change");
          });
        });
      } else {
        console.warn("No submission found for this cell update");
      }
    } else {
      handleChange(rowIndex, key, text);
    }
  }, [rows, dynamicColumns, masterData, handleChange]);

  useEffect(() => {
    (async () => {
      const { setSkuSequence, getSkuSequence } = await import('../repositories/rates');
      const { loadMainTableData } = await import('../repositories/mainTable');
      const { getYesterdayRemarkPlusData } = await import('../repositories/submissions');

      // Update database sequence
      for (let i = 0; i < DEFAULT_SKUS.length; i++) {
        await setSkuSequence(DEFAULT_SKUS[i], i + 1);
      }

      // Load saved data
      const savedData = await loadMainTableData();
      const yesterdayRemarkPlusData = await getYesterdayRemarkPlusData();

      const seq = await getSkuSequence();
      const ordered = seq && seq.length > 0 ? seq.map((s: any) => s.name) : [];
      const missing = DEFAULT_SKUS.filter((n) => !ordered.includes(n));
      const finalOrder = [...ordered, ...missing];
      setRows((prev) => {
        const map: Record<string, any> = {}; prev.forEach((r) => (map[r.name] = r));
        return finalOrder.map((n) => {
          const saved = savedData[n];
          const yesterdayPlus = yesterdayRemarkPlusData[n] || 0;

          if (saved) {
            return {
              name: n,
              jali: saved.jali,
              jaliQua: saved.jali_qua,
              totalQua: saved.total_qua,
              previousQua: yesterdayPlus > 0 ? yesterdayPlus : saved.previous_qua
            };
          }
          return map[n] ?? { name: n, jali: 0, jaliQua: 0, totalQua: 0, previousQua: yesterdayPlus };
        });
      });
    })();
  }, []);

  const totals = useMemo(() => {
    const jali = mainRows.reduce((s, r) => s + (Number(r.jali) || 0), 0);
    const jaliQua = mainRows.reduce((s, r) => s + (Number(r.jaliQua) || 0), 0);
    const totalQua = mainRows.reduce((s, r) => s + (Number(r.totalQua) || 0), 0);
    const previousQua = mainRows.reduce((s, r) => s + (Number(r.previousQua) || 0), 0);

    const extraJali = extraRows.reduce((s, r) => s + (Number(r.jali) || 0), 0);
    const extraJaliQua = extraRows.reduce((s, r) => s + (Number(r.jaliQua) || 0), 0);
    const extraTotalQua = extraRows.reduce((s, r) => s + (Number(r.totalQua) || 0), 0);
    const extraPreviousQua = extraRows.reduce((s, r) => s + (Number(r.previousQua) || 0), 0);

    const dynTotals: Record<string, number> = {};
    const extraDynTotals: Record<string, number> = {};

    const calculateDynTotals = (rowsToSum: any[], targetObj: any, prefix = '') => {
      workers.forEach(w => {
        targetObj[`${prefix}w_${w.id}_sku`] = 0;
        targetObj[`${prefix}w_${w.id}_mr`] = 0;
      });
      targetObj[`${prefix}sku_total`] = 0;
      targetObj[`${prefix}mr_total`] = 0;

      rowsToSum.forEach(r => {
        let rowSkuTotal = 0;
        let rowMrTotal = 0;
        workers.forEach(w => {
          const cell = masterData[w.id]?.[r.name];
          const sku = cell?.sku || 0;
          const mr = cell?.mr || 0;
          targetObj[`${prefix}w_${w.id}_sku`] += sku;
          targetObj[`${prefix}w_${w.id}_mr`] += mr;
          rowSkuTotal += sku;
          rowMrTotal += mr;
        });
        targetObj[`${prefix}sku_total`] += rowSkuTotal;
        targetObj[`${prefix}mr_total`] += rowMrTotal;
      });
    };

    calculateDynTotals(mainRows, dynTotals);
    calculateDynTotals(extraRows, extraDynTotals, 'extra_');

    return { jali, jaliQua, totalQua, previousQua, extraJali, extraJaliQua, extraTotalQua, extraPreviousQua, ...dynTotals, ...extraDynTotals };
  }, [mainRows, extraRows, workers, masterData]);

  // Excel-like navigation
  function handleEnterPress(rowIndex: number, columnIndex: number) {
    const nextRowIndex = rowIndex + 1;
    if (nextRowIndex < rows.length) {
      setFocusedCell({ rowIndex: nextRowIndex, columnIndex });
      const nextRowKey = `${nextRowIndex}-${columnIndex}`;
      setTimeout(() => {
        if (gridRefs.current[nextRowKey]) {
          gridRefs.current[nextRowKey].focus();
        }
      }, 100);
    }
  }

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.headerBar}>
        <Text style={styles.headerTitle}>SUPERVISOR</Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: '#f1f5f9', paddingHorizontal: 10, paddingVertical: 6, borderRadius: 20, borderWidth: 1, borderColor: '#e2e8f0' }}>
            <Feather name="calendar" size={14} color="#64748b" style={{ marginRight: 6 }} />
            <Text style={{ fontSize: 13, fontWeight: '600', color: '#475569' }}>
              {new Date(forDate).toLocaleDateString()} • {getDayOfWeek(new Date(forDate)).slice(0, 3)}
            </Text>
          </View>
          <Pressable onPress={() => setHideTrayQua(prev => !prev)} style={[styles.columnToggleBtn, { paddingHorizontal: 10, paddingVertical: 6 }]}>
            <Text style={styles.columnToggleText}>{hideTrayQua ? 'Show TRAY' : 'Hide TRAY'}</Text>
          </Pressable>
          <Pressable onPress={logout} style={[styles.signOutBtn, { paddingHorizontal: 10, paddingVertical: 6 }]}>
            <Text style={styles.signOutText}>Sign out</Text>
          </Pressable>
        </View>
      </View>
      <KeyboardAvoidingView
        style={styles.gridArea}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        keyboardVerticalOffset={Platform.OS === 'ios' ? 0 : 80}
      >
        <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingHorizontal: 12, paddingBottom: 300 }} keyboardShouldPersistTaps="handled">
          {/* Main Products Section */}
          <ScrollView
            ref={mainScrollRef}
            horizontal
            bounces={false}
            style={{ flex: 1 }}
            contentContainerStyle={{ paddingBottom: 12 }}
            onScroll={handleMainScroll}
            scrollEventThrottle={16}
          >
            <View style={[styles.sheetContainer, { minWidth: undefined, alignSelf: 'flex-start' }]}>
              <GridHeader columns={visibleColumns} />
              <View style={{ flex: 1 }}>
                <ScrollView style={{ flex: 1 }} keyboardShouldPersistTaps="handled">
                  {mainRows.map((row, idx) => {
                    const actualIndex = rows.findIndex(r => r.name === row.name);
                    const mergedRow = { ...row, sr: idx + 1, sku_ref: row.name } as any;
                    workers.forEach(w => {
                      const cell = masterData[w.id]?.[row.name];
                      if (cell) {
                        mergedRow[`w_${w.id}_sku`] = cell.sku;
                        mergedRow[`w_${w.id}_mr`] = cell.mr;
                      }
                    });

                    const sumWorkers = workers.reduce((s, w) => s + (mergedRow[`w_${w.id}_sku`] || 0), 0);
                    const sumMr = workers.reduce((s, w) => s + (mergedRow[`w_${w.id}_mr`] || 0), 0);
                    mergedRow.sku_total = sumWorkers;
                    mergedRow.mr_total = sumMr;

                    const diff = (Number(row.totalQua) || 0) - sumWorkers;
                    mergedRow.sku_remark = diff;
                    if (diff > 0) mergedRow.sku_remarkColor = '#ef4444';
                    else if (diff < 0) mergedRow.sku_remarkColor = '#059669';

                    return (
                      <GridRow
                        key={row.name + idx}
                        columns={visibleColumns}
                        row={mergedRow}
                        rowIndex={actualIndex}
                        onChange={() => { }}
                        onCellChange={handleMasterCellChange}
                        onEnterPress={handleEnterPress}
                      />
                    );
                  })}
                </ScrollView>
              </View>
              <View style={styles.footerRow}>
                {visibleColumns.map((col, idx) => {
                  if (col.key === 'sr') return <Text key={col.key} style={[styles.footerCell, { width: col.width }]} />;
                  if (col.key === 'name') return <Text key={col.key} style={[styles.footerCell, { width: col.width }]}>Main Totals</Text>;
                  if (col.key === 'jali') return <Text key={col.key} style={[styles.footerCell, { width: col.width, textAlign: 'right' }]}>{totals.jali}</Text>;
                  if (col.key === 'jaliQua') return <Text key={col.key} style={[styles.footerCell, { width: col.width, textAlign: 'right' }]}>{totals.jaliQua}</Text>;
                  if (col.key === 'previousQua') return <Text key={col.key} style={[styles.footerCell, { width: col.width, textAlign: 'right' }]}>{totals.previousQua}</Text>;
                  if (col.key === 'totalQua') return <Text key={col.key} style={[styles.footerCell, { width: col.width, textAlign: 'right' }]}>{totals.totalQua}</Text>;

                  if ((totals as any)[col.key] !== undefined) {
                    return <Text key={col.key} style={[styles.footerCell, { width: col.width, textAlign: 'right' }]}>{(totals as any)[col.key]}</Text>;
                  }
                  return <Text key={col.key} style={[styles.footerCell, { width: col.width }]} />;
                })}
              </View>
            </View>
          </ScrollView>

          {/* Extra Products Section */}
          {extraRows.length > 0 && (
            <View style={{ marginTop: 12 }}>
              <Text style={{ fontSize: 16, fontWeight: '600', marginBottom: 8, paddingHorizontal: 4 }}>Extra Products</Text>
              <ScrollView
                ref={extraScrollRef}
                horizontal
                bounces={false}
                style={{ flex: 1 }}
                contentContainerStyle={{ paddingBottom: 12 }}
                onScroll={handleExtraScroll}
                scrollEventThrottle={16}
              >
                <View style={[styles.sheetContainer, { minWidth: undefined, alignSelf: 'flex-start' }]}>
                  <GridHeader columns={visibleColumns} />
                  <View style={{ flex: 1 }}>
                    <ScrollView style={{ flex: 1 }} keyboardShouldPersistTaps="handled">
                      {extraRows.map((row, idx) => {
                        const actualIndex = rows.findIndex(r => r.name === row.name);
                        const mergedRow = { ...row, sr: idx + 1, sku_ref: row.name } as any;
                        workers.forEach(w => {
                          const cell = masterData[w.id]?.[row.name];
                          if (cell) {
                            mergedRow[`w_${w.id}_sku`] = cell.sku;
                            mergedRow[`w_${w.id}_mr`] = cell.mr;
                          }
                        });

                        const sumWorkers = workers.reduce((s, w) => s + (mergedRow[`w_${w.id}_sku`] || 0), 0);
                        const sumMr = workers.reduce((s, w) => s + (mergedRow[`w_${w.id}_mr`] || 0), 0);
                        mergedRow.sku_total = sumWorkers;
                        mergedRow.mr_total = sumMr;

                        const diff = (Number(row.totalQua) || 0) - sumWorkers;
                        mergedRow.sku_remark = diff;
                        if (diff > 0) mergedRow.sku_remarkColor = '#ef4444';
                        else if (diff < 0) mergedRow.sku_remarkColor = '#059669';
                        return (
                          <GridRow
                            key={row.name + idx}
                            columns={visibleColumns}
                            row={mergedRow}
                            rowIndex={actualIndex}
                            onChange={() => { }}
                            onCellChange={handleMasterCellChange}
                            onEnterPress={handleEnterPress}
                          />
                        );
                      })}
                    </ScrollView>
                  </View>
                  <View style={styles.footerRow}>
                    {visibleColumns.map((col, idx) => {
                      if (col.key === 'sr') return <Text key={col.key} style={[styles.footerCell, { width: col.width }]} />;
                      if (col.key === 'name') return <Text key={col.key} style={[styles.footerCell, { width: col.width }]}>Extra Totals</Text>;
                      if (col.key === 'jali') return <Text key={col.key} style={[styles.footerCell, { width: col.width, textAlign: 'right' }]}>{totals.extraJali}</Text>;
                      if (col.key === 'jaliQua') return <Text key={col.key} style={[styles.footerCell, { width: col.width, textAlign: 'right' }]}>{totals.extraJaliQua}</Text>;
                      if (col.key === 'previousQua') return <Text key={col.key} style={[styles.footerCell, { width: col.width, textAlign: 'right' }]}>{totals.extraPreviousQua}</Text>;
                      if (col.key === 'totalQua') return <Text key={col.key} style={[styles.footerCell, { width: col.width, textAlign: 'right' }]}>{totals.extraTotalQua}</Text>;

                      const extraKey = `extra_${col.key}`;
                      if ((totals as any)[extraKey] !== undefined) {
                        return <Text key={col.key} style={[styles.footerCell, { width: col.width, textAlign: 'right' }]}>{(totals as any)[extraKey]}</Text>;
                      }
                      return <Text key={col.key} style={[styles.footerCell, { width: col.width }]} />;
                    })}
                  </View>
                </View>
              </ScrollView>
            </View>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

function SupApprovals() {

  const [items, setItems] = useState<any[]>([]);
  const [date, setDate] = useState<Date | null>(null);
  const [showPicker, setShowPicker] = useState<boolean>(false);
  async function refresh(d: Date | null = date) {
    const rows = await fetchPendingSubmissions();
    if (d) { const day = d.toISOString().slice(0, 10); setItems(rows.filter(r => r.for_date === day)); } else { setItems(rows); }
  }
  useEffect(() => { void refresh(null); }, []);
  useEffect(() => { void refresh(date); }, [date]);
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: '#fff' }}>
      <View style={{ padding: 16, borderBottomWidth: 1, borderColor: '#eee', flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <Text style={{ fontSize: 16, fontWeight: '600' }}>Approvals</Text>
        <Pressable onPress={() => setShowPicker(true)} style={{ paddingHorizontal: 12, paddingVertical: 8, borderWidth: 1, borderColor: '#cbd5e1', borderRadius: 999 }}>
          <Text>{date ? date.toLocaleDateString() : 'All dates'}</Text>
        </Pressable>
        {showPicker ? (<DateTimePicker value={date ?? new Date()} mode="date" onChange={(e: any, d?: Date) => { setShowPicker(false); if (d) setDate(d); }} />) : null}
      </View>
      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: 12, gap: 16 }}>
        {items.map((s) => (
          <View key={s.id} style={{ borderWidth: 1, borderColor: '#e5e7eb', borderRadius: 12, padding: 12, backgroundColor: '#fff' }}>
            <Text style={{ fontWeight: '600' }}>{s.worker} • {s.for_date}</Text>
            <Text>Total: {s.total_amount} • Cash: {s.cash} • Online: {s.online} • Remaining: {s.remaining_due}</Text>
            <View style={{ flexDirection: 'row', gap: 8, marginTop: 8 }}>
              <Pressable onPress={async () => { await approveSubmission(s.id); await refresh(); }} style={{ paddingHorizontal: 12, paddingVertical: 8, backgroundColor: '#10b981', borderRadius: 8 }}>
                <Text style={{ color: 'white' }}>Approve</Text>
              </Pressable>
            </View>
          </View>
        ))}
      </ScrollView>
    </SafeAreaView>
  );
}

function SupPayments() {

  const [items, setItems] = useState<any[]>([]);
  async function refresh() { setItems(await fetchPendingSubmissions()); }
  useEffect(() => { void refresh(); }, []);
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: '#fff' }}>
      <View style={{ padding: 16, borderBottomWidth: 1, borderColor: '#eee' }}>
        <Text style={{ fontSize: 16, fontWeight: '600' }}>Payments</Text>
      </View>
      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: 16, gap: 12 }}>
        {items.map((s) => (
          <View key={s.id} style={{ borderWidth: 1, borderColor: '#e5e7eb', borderRadius: 12, padding: 12, backgroundColor: '#fff' }}>
            <Text style={{ fontWeight: '600' }}>{s.worker} • {s.for_date}</Text>
            <Text>Total: {s.total_amount}</Text>
          </View>
        ))}
      </ScrollView>
    </SafeAreaView>
  );
}

const Tab = createBottomTabNavigator();

export default function Supervisor() {
  return (
    <NavigationContainer independent>
      <Tab.Navigator screenOptions={{ headerShown: false, tabBarActiveTintColor: '#0ea5e9', tabBarStyle: { backgroundColor: '#fff' } }}>
        <Tab.Screen name="Main" component={SupMain} />
        <Tab.Screen name="Approval Data" component={SupApprovals} />
        <Tab.Screen name="Approval Payment" component={SupPayments} />
        <Tab.Screen name="Orders" component={() => <Text style={{ padding: 16 }}>Orders board available in Admin.</Text>} />
        <Tab.Screen name="Total" component={() => <Text style={{ padding: 16 }}>Totals available in Admin.</Text>} />
        <Tab.Screen name="Export" component={() => <Text style={{ padding: 16 }}>Export available in Admin.</Text>} />
        <Tab.Screen name="Settings" component={() => <Text style={{ padding: 16 }}>Settings available in Admin.</Text>} />
      </Tab.Navigator>
    </NavigationContainer>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#fff' },
  headerBar: { paddingTop: 18, paddingBottom: 12, paddingHorizontal: 12, borderBottomWidth: 1, borderColor: '#eee', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  headerTitle: { fontSize: 16, fontWeight: '600' },
  columnToggleBtn: { borderRadius: 999, borderWidth: 1, borderColor: '#cbd5e1', backgroundColor: '#fff' },
  columnToggleText: { color: '#0f172a', fontWeight: '600', fontSize: 12 },
  signOutBtn: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 999, borderWidth: 1, borderColor: '#cbd5e1', backgroundColor: '#fff' },
  signOutText: { color: '#0f172a', fontWeight: '600' },
  gridArea: { flex: 1 },
  sheetContainer: { minWidth: 900, flex: 1, backgroundColor: '#fff', borderWidth: 1, borderColor: '#d1d5db', borderRadius: 12, overflow: 'hidden' },
  footerRow: { flexDirection: 'row', borderTopWidth: 2, borderColor: '#d1d5db', backgroundColor: '#f9fafb', paddingVertical: 8 },
  footerCell: { paddingHorizontal: 8, fontWeight: '600', fontSize: 13, color: '#1f2937' },
});


