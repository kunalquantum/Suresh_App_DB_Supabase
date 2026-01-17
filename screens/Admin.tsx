import { useEffect, useMemo, useState, useRef } from 'react';
import { SafeAreaView, View, StyleSheet, Text, ScrollView, Pressable, Platform, Alert, KeyboardAvoidingView, ActivityIndicator, TextInput } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { NavigationContainer } from '@react-navigation/native';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { GridHeader } from '../components/grid/GridHeader';
import { GridRow } from '../components/grid/GridRow';
import { LocationPicker } from '../components/ui/LocationPicker';

import {
    fetchPendingSubmissions, approveSubmission, updateSubmissionPayments, fetchPendingCount, fetchSubmissionLines, upsertSubmissionLineFull, updateSubmissionTotals, fetchApprovedTotalsBySku, fetchSubmissionsInRange,
    fetchTodaySubmissionStatus, clearPendingSubmissions, fetchMrRanking, upsertOrderTotal, getCarryoverForDate, fetchOrderTotalsByDate, getYesterdayRemarkPlusData, fetchLocationOrdersForDate, updateLocationOrder, updateLocationOrderWithSync, getLocationFromColumnKey, LOCATION_COLUMNS, upsertExtraOrder, upsertRemarkPlusData, upsertLocationOrderPreviousBalance, updateLocationTotalOrder
} from '../repositories/submissions';
import { expireOldPending } from '../repositories/submissions';
import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import * as XLSX from 'xlsx';
import DateTimePicker from '@react-native-community/datetimepicker';
import { useCallback } from 'react';
import { LabeledInput } from '../components/ui/LabeledInput';
import { getWorkers, getWorkerDetails, updateUserLocation, deleteUser } from '../repositories/users';
import { getSkuSequence, getWorkerRates, setWorkerRate, setSkuSequence, setWorkerDbRate, getWorkerDbRates, applyRateToAllWorkers, applyDbRateToAllWorkers, getWorkerMrp, setWorkerMrp, applyMrpToAllWorkers, getWorkerAwRates, setWorkerAwRate, applyAwRateToAllWorkers } from '../repositories/rates';
import { saveMainTableData, loadMainTableData, saveAllMainTableData, type MainTableData } from '../repositories/mainTable';
import { useAuth } from '../auth/AuthContext';
import * as ImagePicker from 'expo-image-picker';
import { uploadPopupBackground } from '../repositories/settings';
import { supabase } from '../db/supabase';

type Line = {
    name: string;
    jali?: number;
    jaliQua?: number;
    totalQua?: number; // computed: jali + jaliQua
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

const DEFAULT_SKUS: string[] = [
    'LARGE 350', 'ECO 800', 'HALF 150', 'POP 500', 'BR 400', 'FRT 200', 'H ATTA 200', 'MD 200', 'MG 400', 'WW 450', 'WW 250', 'H SLICE 450', '600 GM', 'BR 200', 'POP 250', 'MG 200', 'ATTA 400', 'BUN 70', 'A.KULCHA', 'M.KULCHA', 'BUR 200', 'BUR 100', 'PAV 250', 'GAR 300', 'BOMB.PAV', 'VAN 50', 'CHO 50', 'M PIZZA 150', 'M BUN', 'SLICE', "D'nt Worry", 'FINGER', 'TOAST', 'C.ROLL'
];



// Helper function to get day of week
const getDayOfWeek = (date: Date): string => {
    const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    return days[date.getDay()];
};

// Main pricing table
export function AdminMain() {
    const { logout } = useAuth();

    const [forDate] = useState<string>(() => new Date().toISOString().slice(0, 10));
    const [hideTrayQua, setHideTrayQua] = useState<boolean>(false);

    // Master Table State
    const [workers, setWorkers] = useState<Array<{ id: number; label: string }>>([]);
    const [masterData, setMasterData] = useState<Record<number, Record<string, { sku: number; mr: number; id: number; submission_id: number }>>>({});
    const [dynamicColumns, setDynamicColumns] = useState<any[]>([]);

    // Location Payment Data State (grouped by location key)
    const [locationPaymentData, setLocationPaymentData] = useState<Record<string, { cash: number; online: number }>>({});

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
                    title: 'SKU',
                    width: 90,
                    align: 'right',
                    keyboard: 'numeric',
                    workerId: worker.id,
                    field: 'sku'
                });
                mrCols.push({
                    key: `w_${worker.id}_mr`,
                    title: 'MR',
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

        // Fetch location payment data (cash/online grouped by location)
        await fetchLocationPaymentData();
    }, [forDate]);

    const fetchLocationPaymentData = useCallback(async () => {
        try {
            const { getWorkers } = await import('../repositories/users');
            const workers = await getWorkers();

            // Fetch all submissions for today
            const { data: submissions, error } = await supabase
                .from('submissions')
                .select('user_id, cash, online, users!inner(location)')
                .eq('for_date', forDate);

            if (error) throw error;

            // Group by location and sum cash/online
            const locationPayments: Record<string, { cash: number; online: number }> = {};

            // Initialize all locations
            const locations = [
                'prabhadevi_1', 'prabhadevi_2', 'parel', 'saat_rasta', 'sea_face',
                'worli_bdd', 'worli_mix', 'matunga', 'mahim', 'koli_wada'
            ];
            locations.forEach(loc => {
                locationPayments[loc] = { cash: 0, online: 0 };
            });

            // Map location names to keys
            const locationMap: Record<string, string> = {
                'PRABHADEVI 1': 'prabhadevi_1',
                'PRABHADEVI 2': 'prabhadevi_2',
                'PAREL': 'parel',
                'SAAT RASTA': 'saat_rasta',
                'SEA FACE': 'sea_face',
                'WORLI B.D.D': 'worli_bdd',
                'WORLI BDD': 'worli_bdd',
                'WORLI MIX': 'worli_mix',
                'MATUNGA': 'matunga',
                'MAHIM': 'mahim',
                'KOLI WADA': 'koli_wada'
            };

            // Sum up payments by location
            submissions?.forEach((sub: any) => {
                const userLocation = sub.users?.location?.toUpperCase() || '';
                const locationKey = locationMap[userLocation];

                if (locationKey && locationPayments[locationKey]) {
                    locationPayments[locationKey].cash += Number(sub.cash) || 0;
                    locationPayments[locationKey].online += Number(sub.online) || 0;
                }
            });

            setLocationPaymentData(locationPayments);
        } catch (error) {
            console.error('Error fetching location payment data:', error);
        }
    }, [forDate]);

    useEffect(() => {
        void fetchMasterData();
        // Poll for live updates every 10s? Or just rely on manual refresh? 
        // User asked for "live". Polling is safest for V1.
        const interval = setInterval(fetchMasterData, 5000);
        return () => clearInterval(interval);
    }, [fetchMasterData]);


    const [rows, setRows] = useState<Line[]>(() => {
        // Data from the spreadsheet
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
            const totalQua = (0 * data.jali) + 0; // Tray=0, TrayQua=data.jali, previousQua=0
            return {
                name,
                jali: 0, // TRAY column starts at 0
                jaliQua: data.jali, // TRAY QUA. gets the JALI values
                totalQua: totalQua,
                previousQua: 0
            };
        });
    });

    // Partition SKUs into main (up to M PIZZA 150) and extra products
    const mPizzaIndex = DEFAULT_SKUS.findIndex((n) => n === 'M PIZZA 150');
    const mainSkuNames = mPizzaIndex >= 0 ? DEFAULT_SKUS.slice(0, mPizzaIndex + 1) : DEFAULT_SKUS;
    const extraSkuNames = mPizzaIndex >= 0 ? DEFAULT_SKUS.slice(mPizzaIndex + 1) : [];
    const mainRows = rows.filter((r) => mainSkuNames.includes(r.name));
    const extraRows = rows.filter((r) => extraSkuNames.includes(r.name));

    // Filter columns based on hidden state - only hide TRAY QTY if requested
    const visibleColumns = useMemo(() => {
        const base = PRICING_COLUMNS.filter(col => !(hideTrayQua && col.key === 'jaliQua'));
        const spacer = { key: 'spacer_base', title: '', width: 40, editable: false, backgroundColor: '#f1f5f9' };
        return [...base, spacer, ...dynamicColumns];
    }, [hideTrayQua, dynamicColumns]);

    const [focusedCell, setFocusedCell] = useState<{ rowIndex: number, columnIndex: number } | null>(null);
    const gridRefs = useRef<{ [key: string]: any }>({});
    const mainScrollRef = useRef<ScrollView>(null);
    const extraScrollRef = useRef<ScrollView>(null);
    const paymentScrollRef = useRef<ScrollView>(null);
    const isScrolling = useRef<boolean>(false);

    // Synchronized scrolling handlers
    const handleMainScroll = (event: any) => {
        if (isScrolling.current) return;
        const scrollX = event.nativeEvent.contentOffset.x;
        isScrolling.current = true;
        extraScrollRef.current?.scrollTo({ x: scrollX, animated: false });
        paymentScrollRef.current?.scrollTo({ x: scrollX, animated: false });
        setTimeout(() => { isScrolling.current = false; }, 50);
    };

    const handleExtraScroll = (event: any) => {
        if (isScrolling.current) return;
        const scrollX = event.nativeEvent.contentOffset.x;
        isScrolling.current = true;
        mainScrollRef.current?.scrollTo({ x: scrollX, animated: false });
        paymentScrollRef.current?.scrollTo({ x: scrollX, animated: false });
        setTimeout(() => { isScrolling.current = false; }, 50);
    };

    const handlePaymentScroll = (event: any) => {
        if (isScrolling.current) return;
        const scrollX = event.nativeEvent.contentOffset.x;
        isScrolling.current = true;
        mainScrollRef.current?.scrollTo({ x: scrollX, animated: false });
        extraScrollRef.current?.scrollTo({ x: scrollX, animated: false });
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
            // compute total quantity: (jali * jaliQua) + previousQua
            row.totalQua = (Number(row.jali) || 0) * (Number(row.jaliQua) || 0) + (Number(row.previousQua) || 0);
            next[rowIndex] = row as Line;

            // Save to database when editable fields change
            if (['jali', 'jaliQua', 'previousQua'].includes(key)) {
                saveMainTableData({
                    sku_name: row.name,
                    jali: Number(row.jali) || 0,
                    jali_qua: Number(row.jaliQua) || 0,
                    previous_qua: Number(row.previousQua) || 0,
                    total_qua: Number(row.totalQua) || 0
                }).catch(console.error);
            }

            return next;
        });
    }, []);

    const handleMasterCellChange = useCallback((rowIndex: number, key: string, text: string) => {
        // Check if it's a dynamic column
        if (key.startsWith('w_')) {
            // key format: w_{userId}_{sku|mr}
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
                const skuline = userRec[rowName] || { sku: 0, mr: 0, id: 0, submission_id: 0 }; // 0 ids wont work for update but fetch will fix it eventualy. 
                // Actually if submission_id is 0, we can't update. We need a submission to exist.
                // The user said "autopopulated" which implies existing. If manual entry, we need to know submission_id.
                // For now, only update if we have a submissionId from fetch.
                return {
                    ...prev,
                    [userId]: {
                        ...userRec,
                        [rowName]: { ...skuline, [field]: val }
                    }
                };
            });

            // Call backend API
            // We need submission_id. It's in masterData.
            const currentData = masterData[userId]?.[rowName];
            if (currentData && currentData.submission_id) {
                import('../repositories/submissions').then(({ updateSubmissionLineCell }) => {
                    updateSubmissionLineCell(currentData.submission_id, rowName, field, val).catch(err => {
                        console.error("Failed to update master cell", err);
                        Alert.alert("Error", "Failed to save cell change");
                        // Revert?
                    });
                });
            } else {
                console.warn("No submission found for this cell update - skipping backend update pending properly logic for creating submissions via admin table.");
                // In V1 we skip if no submission exists
            }

        } else {
            handleChange(rowIndex, key, text);
        }
    }, [rows, dynamicColumns, masterData, handleChange]);


    useEffect(() => {
        (async () => {
            // Update database sequence to match the new DEFAULT_SKUS order
            for (let i = 0; i < DEFAULT_SKUS.length; i++) {
                await setSkuSequence(DEFAULT_SKUS[i], i + 1);
            }

            // Load saved data from database
            const savedData = await loadMainTableData();

            // Get yesterday's remark + data to populate today's previous column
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
            // Init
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
        // For extra rows, we might need unique keys if we want to differentiate in footer map?
        // Actually, the footer map iterates columns. Columns keys are `w_id_sku`.
        // So `dynTotals` handles Main Footer.
        // `extraDynTotals` handles Extra Footer.
        // But keys are same. I should store them separately or use prefix?
        // Let's use `extra` prefix logic for manual extraction or just return an object `extraDyn`?
        // The return object is flat.
        // So I will prefix extra keys with `extra_`? Column keys don't have prefix.
        // Footer loop logic: `if (inExtraSection) key = 'extra_' + col.key`?
        // Currently `totals` has `extraJali`.
        // I will use `extra_` prefix for dynamic keys in the return object.
        calculateDynTotals(extraRows, extraDynTotals, 'extra_');

        return { jali, jaliQua, totalQua, previousQua, extraJali, extraJaliQua, extraTotalQua, extraPreviousQua, ...dynTotals, ...extraDynTotals };
    }, [mainRows, extraRows, workers, masterData]);

    // Excel-like navigation: move to next row when Enter is pressed
    function handleEnterPress(rowIndex: number, columnIndex: number) {
        const nextRowIndex = rowIndex + 1;
        if (nextRowIndex < rows.length) {
            // Focus the same column in the next row
            setFocusedCell({ rowIndex: nextRowIndex, columnIndex });
            // Find the next editable cell in the same column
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
                <Text style={styles.headerTitle}>ADMIN</Text>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: '#f1f5f9', paddingHorizontal: 10, paddingVertical: 6, borderRadius: 20, borderWidth: 1, borderColor: '#e2e8f0' }}>
                        <Feather name="calendar" size={14} color="#64748b" style={{ marginRight: 6 }} />
                        <Text style={{ fontSize: 13, fontWeight: '600', color: '#475569' }}>
                            {new Date(forDate).toLocaleDateString()} • {getDayOfWeek(new Date(forDate)).slice(0, 3)}
                        </Text>
                    </View>
                    <Pressable onPress={() => {
                        // Toggle TRAY QTY column visibility
                        setHideTrayQua(prev => !prev);
                    }} style={[styles.columnToggleBtn, { paddingHorizontal: 10, paddingVertical: 6 }]}>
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
                            {/* Location Header Row */}
                            <View style={{ flexDirection: 'row', borderBottomWidth: 1, borderBottomColor: '#e2e8f0', backgroundColor: '#f8fafc', alignItems: 'center', height: 40 }}>
                                {visibleColumns.map((col: any, index: number) => {
                                    if (col.workerId) {
                                        const worker = workers.find(w => w.id === col.workerId);
                                        return <Text key={col.key} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.5} style={[styles.footerCell, { width: col.width, textAlign: 'right', fontWeight: 'bold', fontSize: 11, color: '#64748b' }]}>
                                            {worker ? worker.label.toUpperCase() : ''}
                                        </Text>;
                                    }
                                    return <View key={col.key} style={{ width: col.width }} />;
                                })}
                            </View>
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
                                                onChange={() => { }} // Deprecated but required by types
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
                                    {/* Location Header Row */}
                                    <View style={{ flexDirection: 'row', borderBottomWidth: 1, borderBottomColor: '#e2e8f0', backgroundColor: '#f8fafc', alignItems: 'center', height: 40 }}>
                                        {visibleColumns.map((col: any, index: number) => {
                                            if (col.workerId) {
                                                const worker = workers.find(w => w.id === col.workerId);
                                                return <Text key={col.key} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.5} style={[styles.footerCell, { width: col.width, textAlign: 'right', fontWeight: 'bold', fontSize: 11, color: '#64748b' }]}>
                                                    {worker ? worker.label.toUpperCase() : ''}
                                                </Text>;
                                            }
                                            return <View key={col.key} style={{ width: col.width }} />;
                                        })}
                                    </View>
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
                                                        onChange={() => { }} // Deprecated but required by types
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

                    {/* Location Payment Summary Section */}
                    <View style={{ marginTop: 20, marginBottom: 40 }}>
                        <Text style={{ fontSize: 16, fontWeight: '600', marginBottom: 8, paddingHorizontal: 4 }}>Location Payments</Text>
                        <ScrollView
                            ref={paymentScrollRef}
                            horizontal
                            bounces={false}
                            showsHorizontalScrollIndicator={true}
                            onScroll={handlePaymentScroll}
                            scrollEventThrottle={16}
                            style={{ flex: 1 }}
                        >
                            <View style={[styles.sheetContainer, { minWidth: undefined, alignSelf: 'flex-start' }]}>
                                {/* Header Row - Location Names */}
                                <View style={{ flexDirection: 'row', borderBottomWidth: 1, borderBottomColor: '#e2e8f0', backgroundColor: '#f8fafc', alignItems: 'center', height: 40 }}>
                                    {visibleColumns.map((col: any, index: number) => {
                                        if (!col.workerId) {
                                            if (index === 0) return <Text key={col.key} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.5} style={[styles.footerCell, { width: col.width, fontWeight: 'bold', fontSize: 11, color: '#64748b' }]}>PAYMENT TYPE</Text>;
                                            if (col.key === 'sku_total') {
                                                return <Text key={col.key} style={[styles.footerCell, { width: col.width, textAlign: 'right', fontWeight: 'bold', fontSize: 11, color: '#64748b' }]}>TOTAL</Text>;
                                            }
                                            return <View key={col.key} style={{ width: col.width }} />;
                                        }

                                        if (col.field === 'sku') {
                                            const worker = workers.find(w => w.id === col.workerId);
                                            return <Text key={col.key} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.5} style={[styles.footerCell, { width: col.width, textAlign: 'right', fontWeight: 'bold', fontSize: 11, color: '#64748b' }]}>
                                                {worker ? worker.label.toUpperCase() : ''}
                                            </Text>;
                                        }
                                        return <View key={col.key} style={{ width: col.width }} />;
                                    })}
                                </View>

                                {/* Cash Row */}
                                <View style={{ flexDirection: 'row', borderBottomWidth: 1, borderBottomColor: '#e2e8f0', backgroundColor: '#fff', alignItems: 'center', height: 40 }}>
                                    {visibleColumns.map((col: any, index: number) => {
                                        // Fixed Columns / Spacers
                                        if (!col.workerId) {
                                            if (index === 0) return <Text key={col.key} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.5} style={[styles.footerCell, { width: col.width, fontWeight: 'bold' }]}>CASH</Text>;
                                            if (col.key === 'sku_total') {
                                                const total = Object.values(locationPaymentData).reduce((s, d) => s + (d?.cash || 0), 0);
                                                return <Text key={col.key} style={[styles.footerCell, { width: col.width, textAlign: 'right', fontWeight: 'bold', color: '#14532d' }]}>{total}</Text>;
                                            }
                                            return <View key={col.key} style={{ width: col.width }} />;
                                        }

                                        // Worker Columns - Align with SKU
                                        if (col.field === 'sku') {
                                            const worker = workers.find(w => w.id === col.workerId);
                                            const key = worker ? worker.label.toLowerCase().replace(/ /g, '_') : '';
                                            const val = locationPaymentData[key]?.cash || 0;
                                            return <Text key={col.key} style={[styles.footerCell, { width: col.width, textAlign: 'right', color: '#166534', fontWeight: '600' }]}>{val}</Text>;
                                        }

                                        // Other columns (MR)
                                        return <View key={col.key} style={{ width: col.width }} />;
                                    })}
                                </View>

                                {/* Online Row */}
                                <View style={{ flexDirection: 'row', borderBottomWidth: 1, borderBottomColor: '#e2e8f0', backgroundColor: '#f8fafc', alignItems: 'center', height: 40 }}>
                                    {visibleColumns.map((col: any, index: number) => {
                                        if (!col.workerId) {
                                            if (index === 0) return <Text key={col.key} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.5} style={[styles.footerCell, { width: col.width, fontWeight: 'bold' }]}>ONLINE</Text>;
                                            if (col.key === 'sku_total') {
                                                const total = Object.values(locationPaymentData).reduce((s, d) => s + (d?.online || 0), 0);
                                                return <Text key={col.key} style={[styles.footerCell, { width: col.width, textAlign: 'right', fontWeight: 'bold', color: '#075985' }]}>{total}</Text>;
                                            }
                                            return <View key={col.key} style={{ width: col.width }} />;
                                        }

                                        if (col.field === 'sku') {
                                            const worker = workers.find(w => w.id === col.workerId);
                                            const key = worker ? worker.label.toLowerCase().replace(/ /g, '_') : '';
                                            const val = locationPaymentData[key]?.online || 0;
                                            return <Text key={col.key} style={[styles.footerCell, { width: col.width, textAlign: 'right', color: '#0369a1', fontWeight: '600' }]}>{val}</Text>;
                                        }
                                        return <View key={col.key} style={{ width: col.width }} />;
                                    })}
                                </View>

                                {/* Total Row (Cash + Online) */}
                                <View style={{ flexDirection: 'row', borderBottomWidth: 1, borderBottomColor: '#e2e8f0', backgroundColor: '#f0fdf4', alignItems: 'center', height: 40 }}>
                                    {visibleColumns.map((col: any, index: number) => {
                                        // Fixed Columns
                                        if (!col.workerId) {
                                            if (index === 0) return <Text key={col.key} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.5} style={[styles.footerCell, { width: col.width, fontWeight: 'bold', fontSize: 11, color: '#64748b' }]}>TOTAL</Text>;
                                            if (col.key === 'sku_total') {
                                                const grandTotal = Object.values(locationPaymentData).reduce((s, d) => s + (d?.cash || 0) + (d?.online || 0), 0);
                                                return <Text key={col.key} style={[styles.footerCell, { width: col.width, textAlign: 'right', fontWeight: 'bold', fontSize: 12, color: '#000' }]}>{grandTotal}</Text>;
                                            }
                                            return <View key={col.key} style={{ width: col.width }} />;
                                        }

                                        // Worker Columns
                                        if (col.field === 'sku') {
                                            const worker = workers.find(w => w.id === col.workerId);
                                            const key = worker ? worker.label.toLowerCase().replace(/ /g, '_') : '';
                                            const total = (locationPaymentData[key]?.cash || 0) + (locationPaymentData[key]?.online || 0);
                                            return <Text key={col.key} style={[styles.footerCell, { width: col.width, textAlign: 'right', fontWeight: 'bold', fontSize: 12, color: '#000' }]}>{total}</Text>;
                                        }
                                        return <View key={col.key} style={{ width: col.width }} />;
                                    })}
                                </View>
                            </View>
                        </ScrollView>
                    </View>
                </ScrollView>
            </KeyboardAvoidingView>
        </SafeAreaView>
    );
}

// Orders board (dynamic columns per worker)
export function AdminOrders() {
    const { logout } = useAuth();

    // Use local time logic
    const [date, setDate] = useState<Date>(new Date());
    const [showPicker, setShowPicker] = useState<boolean>(false);

    const toLocalISOString = (d: Date) => {
        const offset = d.getTimezoneOffset() * 60000;
        return new Date(d.getTime() - offset).toISOString().slice(0, 10);
    };

    const forDate = useMemo(() => toLocalISOString(date), [date]);

    const [rows, setRows] = useState<any[]>(() => DEFAULT_SKUS.map((name) => ({ name })));
    const [focusedCell, setFocusedCell] = useState<{ rowIndex: number, columnIndex: number } | null>(null);
    const [selectedRowIndex, setSelectedRowIndex] = useState<number | null>(null);
    const gridRefs = useRef<{ [key: string]: any }>({});

    const jaliDataRef = useRef<Record<string, number>>({});

    useMemo(() => {
        (async () => {
            console.log(`Loading Admin Orders data for date: ${forDate}`);

            // Load Jali / Master Data
            try {
                const mtd = await loadMainTableData();
                const jaliMap: Record<string, number> = {};
                Object.values(mtd).forEach(item => {
                    // USE TRAY QTY (jali_qua) as the divisor (Tray Size) per user request
                    if (item.jali_qua > 0) jaliMap[item.sku_name] = item.jali_qua;
                });
                // If DB is empty, fall back to defaults (optional, but good for safety) or just use empty
                jaliDataRef.current = jaliMap;
            } catch (err) {
                console.error("Failed to load Jali data", err);
            }

            const rowMap: Record<string, any> = {};
            for (const name of DEFAULT_SKUS) rowMap[name] = { name };

            // Load location orders from the new location_orders table
            const locationOrders = await fetchLocationOrdersForDate(forDate);
            console.log(`Found ${locationOrders.length} location orders for ${forDate}`);

            // Prefill carryover from yesterday into remark / will also initialize total_qty to carryover
            const carry = await getCarryoverForDate(forDate);

            // Get yesterday's extra orders to populate today's previous balance
            const yesterdayExtraOrders = await getYesterdayExtraOrders(forDate);

            // Populate location orders data
            locationOrders.forEach((order) => {
                if (rowMap[order.sku_name]) {
                    // Debug specific SKU to see if data flows
                    if (order.sku_name === 'LARGE 350') {
                        console.log(`[AdminDebug] Merging order for LARGE 350:`, order);
                    }

                    const manualTotal = order.manual_total_order;
                    const hasManual = manualTotal !== undefined && manualTotal !== null;

                    rowMap[order.sku_name] = {
                        ...rowMap[order.sku_name],
                        prabhadevi_1: order.prabhadevi_1 || 0,
                        prabhadevi_2: order.prabhadevi_2 || 0,
                        parel: order.parel || 0,
                        saat_rasta: order.saat_rasta || 0,
                        sea_face: order.sea_face || 0,
                        worli_bdd: order.worli_bdd || 0,
                        worli_mix: order.worli_mix || 0,
                        matunga: order.matunga || 0,
                        mahim: order.mahim || 0,
                        koli_wada: order.koli_wada || 0,
                        previous_balance: order.previous_balance || 0,
                        // Load manual total order if present
                        total_order: hasManual ? manualTotal : (rowMap[order.sku_name].total_order || 0),
                        manual_total_order: hasManual
                    };
                } else {
                    console.log(`[AdminDebug] SKU Mismatch! DB has '${order.sku_name}' but not found in Defaults.`);
                }
            });

            Object.keys(rowMap).forEach((name) => {
                const c = carry[name] || 0;
                if (c) {
                    rowMap[name].total_qty = Number(rowMap[name].total_qty || 0) + c;
                    rowMap[name].carryover = c;
                }

                // Set previous balance from yesterday's extra order if not already set
                if (!rowMap[name].previous_balance) {
                    const yesterdayExtra = yesterdayExtraOrders[name] || 0;
                    if (yesterdayExtra > 0) {
                        rowMap[name].previous_balance = yesterdayExtra;
                    }
                }

                // Initialize remark color for each row
                recomputeRemark(rowMap[name]);
            });
            setRows(Object.values(rowMap));
        })();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [forDate]);

    const dynamicColumns = useMemo(() => {
        return [
            { key: 'name', title: 'SKU NAME', width: 160 },
            { key: 'previous_balance', title: 'PREV BAL', width: 60, align: 'right' as const, keyboard: 'numeric' as const, color: '#dc2626', fontWeight: 'bold' as const, backgroundColor: '#fef2f2' },
            { key: 'prabhadevi_1', title: 'PRABHADEVI\n1', width: 60, align: 'right' as const, keyboard: 'numeric' as const },
            { key: 'prabhadevi_2', title: 'PRABHADEVI\n2', width: 60, align: 'right' as const, keyboard: 'numeric' as const },
            { key: 'parel', title: 'PAREL', width: 60, align: 'right' as const, keyboard: 'numeric' as const },
            { key: 'saat_rasta', title: 'SAAT\nRASTA', width: 60, align: 'right' as const, keyboard: 'numeric' as const },
            { key: 'sea_face', title: 'SEA\nFACE', width: 60, align: 'right' as const, keyboard: 'numeric' as const },
            { key: 'worli_bdd', title: 'WORLI\nB.D.D', width: 60, align: 'right' as const, keyboard: 'numeric' as const },
            { key: 'worli_mix', title: 'WORLI\nMIX', width: 60, align: 'right' as const, keyboard: 'numeric' as const },
            { key: 'matunga', title: 'MATUNGA', width: 60, align: 'right' as const, keyboard: 'numeric' as const },
            { key: 'mahim', title: 'MAHIM', width: 60, align: 'right' as const, keyboard: 'numeric' as const },
            { key: 'koli_wada', title: 'KOLI\nWADA', width: 60, align: 'right' as const, keyboard: 'numeric' as const },
            { key: 'total_qty', title: 'TOTAL\nQTY', width: 60, align: 'right' as const, editable: false, color: '#059669', fontWeight: 'bold' as const, backgroundColor: '#f0fdf4' },
            { key: 'total_order', title: 'TOTAL\nORDER', width: 60, align: 'right' as const, keyboard: 'numeric' as const, color: '#7c3aed', fontWeight: 'bold' as const, backgroundColor: '#f3f0ff' },
            { key: 'remark', title: 'REMARK', width: 80, colorKey: 'remarkColor', backgroundColorKey: 'remarkBackgroundColor', fontWeightKey: 'remarkFontWeight' },
        ];
    }, []);

    const recomputeRemark = useCallback((row: any) => {
        // Calculate total orders from all location columns
        const locationColumns = ['prabhadevi_1', 'prabhadevi_2', 'parel', 'saat_rasta', 'sea_face', 'worli_bdd', 'worli_mix', 'matunga', 'mahim', 'koli_wada'];
        const locationOrders = locationColumns.reduce((s, col) => s + (Number(row[col]) || 0), 0);

        // Get previous balance
        const previousBalance = Number(row.previous_balance) || 0;

        // TOTAL QTY = only location orders (previous balance NOT included in total quantity)
        row.total_qty = locationOrders;

        // Calculate total order based on total quantity (location orders + previous balance)
        // ONLY if not manually modified
        if (!row.manual_total_order) {
            const jali = jaliDataRef.current[row.name] || 1;
            if (jali > 0) {
                // Total order = floor(total quantity / jali) - whole number of trays
                row.total_order = Math.floor(row.total_qty / jali);
                // Debug calculation for user reported issue
                if (row.name === 'LARGE 350') {
                    console.log(`[CalcDebug] ${row.name}: Qty=${row.total_qty}, Jali=${jali} => Order=${row.total_order} (Rem: ${row.total_qty % jali})`);
                }
            } else {
                row.total_order = 0;
            }
        }

        // REMARK logic: Show extra remaining and previous balance
        const jali = jaliDataRef.current[row.name] || 1;
        // Calculate remaining based on the (potentially manual) total_order
        // Remainder = Total Qty - (Orders * Capacity)
        const extraRemaining = row.total_qty - (row.total_order * jali);

        let remarkParts = [];

        // Add extra remaining with + sign if > 0
        if (extraRemaining > 0) {
            remarkParts.push(`+${extraRemaining}`);
        } else if (extraRemaining < 0) {
            // Negative remaining (Shortage based on order)
            remarkParts.push(`${extraRemaining}`);
        }

        // Add previous balance with - sign if != 0
        if (previousBalance !== 0) {
            remarkParts.push(`-${Math.abs(previousBalance)}`);
        }

        // Set remark
        if (remarkParts.length === 0) {
            row.remark = '0';
            row.remarkColor = undefined;
            row.remarkBackgroundColor = undefined;
            row.remarkFontWeight = undefined;
        } else {
            row.remark = remarkParts.join(' ');

            // Check if remark contains + sign (extra remaining)
            const hasExtra = remarkParts.some(part => part.startsWith('+'));

            // Check if remark contains shortage (negative extra, but NOT previous balance which starts with -)
            // Actually, simply check if extraRemaining is !== 0

            if (extraRemaining !== 0) {
                // Bold and color if there's a surplus or deficit from today's order
                row.remarkColor = '#ef4444'; // Red text
                row.remarkBackgroundColor = extraRemaining > 0 ? '#10b981' : '#fee2e2'; // Green bg for +, Light Red for -
                row.remarkFontWeight = 'bold';
            } else {
                // Color based on previous balance only
                if (previousBalance > 0) {
                    row.remarkColor = '#10b981'; // Green for positive previous balance
                    row.remarkBackgroundColor = undefined;
                    row.remarkFontWeight = undefined;
                } else if (previousBalance < 0) {
                    row.remarkColor = '#ef4444'; // Red for negative previous balance
                    row.remarkBackgroundColor = undefined;
                    row.remarkFontWeight = undefined;
                } else {
                    row.remarkColor = '#7c3aed'; // Purple (shouldn't reach here if len > 0)
                    row.remarkBackgroundColor = undefined;
                    row.remarkFontWeight = undefined;
                }
            }
        }
    }, []);

    const handleCellChange = useCallback(async (rowIndex: number, key: string, text: string) => {
        const locationColumns = ['previous_balance', 'prabhadevi_1', 'prabhadevi_2', 'parel', 'saat_rasta', 'sea_face', 'worli_bdd', 'worli_mix', 'matunga', 'mahim', 'koli_wada'];
        const isNumeric = locationColumns.includes(key) || key === 'total_order';
        const nextVal = isNumeric ? (Number(text) || 0) : text;

        // Auto-select row when editing
        setSelectedRowIndex(rowIndex);

        setRows((prev) => {
            const next = [...prev];
            // If total_order is manually edited, flag it
            const manualFlag = key === 'total_order' ? { manual_total_order: true } : {};
            const updated = { ...next[rowIndex], [key]: nextVal, ...manualFlag } as any;

            recomputeRemark(updated);
            next[rowIndex] = updated;

            // Updated database logic moved inside setRows callback (executed immediately but async)
            if (key === 'total_order') {
                (async () => {
                    await updateLocationTotalOrder(forDate, updated.name, Number(nextVal) || 0);
                    console.log(`Updated manual total order for ${updated.name}: ${nextVal}`);
                })();
            }

            if (locationColumns.includes(key)) {
                // Use the LOCALLY computed 'updated' row to avoid dependency on 'rows' state
                (async () => {
                    const r = updated;
                    // Update the specific location column in location_orders table and sync to worker SKU
                    if (key !== 'previous_balance') {
                        const location = getLocationFromColumnKey(key);
                        if (location) {
                            await updateLocationOrderWithSync(forDate, r.name, location, Number(nextVal) || 0);
                            console.log(`Updated ${r.name} for ${location}: ${nextVal} and synced to worker SKU`);
                        } else {
                            // Fallback to old method if location mapping fails
                            await updateLocationOrder(forDate, r.name, key, Number(nextVal) || 0);
                        }
                    }

                    // Also update the legacy order_totals for backward compatibility
                    // We need to re-calc locationOrders from the 'updated' row
                    const locCols = ['prabhadevi_1', 'prabhadevi_2', 'parel', 'saat_rasta', 'sea_face', 'worli_bdd', 'worli_mix', 'matunga', 'mahim', 'koli_wada'];
                    const locationOrders = locCols.reduce((s, col) => s + (Number(r[col]) || 0), 0);

                    await upsertOrderTotal(forDate, r.name, locationOrders, 0);

                    // Store extra order for tomorrow's previous balance
                    // Updated logic: if jali > 0, we can calculate what "should" be left, 
                    // but DB storage of "extra order" might need to match "surplus" logic.
                    // However, updateLocationOrderWithSync is the main persistent storage now.
                    // We can skip deep logic here if "Finalize" button handles the real carryover.
                })();
            }

            return next;
        });
    }, [forDate, recomputeRemark]);

    const handleRowSelect = (rowIndex: number) => {
        setSelectedRowIndex(selectedRowIndex === rowIndex ? null : rowIndex);
    };

    // Store extra order for a specific date and SKU
    async function storeExtraOrderForDate(date: string, skuName: string, extraOrder: number) {
        try {
            await upsertExtraOrder(date, skuName, extraOrder);
        } catch (error) {
            console.error('Error storing extra order:', error);
        }
    }

    // Store remark + data for tomorrow's main table previous column
    async function storeRemarkPlusDataForDate(date: string, skuName: string, remarkPlusData: number) {
        try {
            await upsertRemarkPlusData(date, skuName, remarkPlusData);
        } catch (error) {
            console.error('Error storing remark plus data:', error);
        }
    }


    // Get extra orders from yesterday for today's previous balance
    async function getYesterdayExtraOrders(todayDate: string) {
        try {
            const yesterday = new Date(todayDate);
            yesterday.setDate(yesterday.getDate() - 1);
            const yesterdayStr = yesterday.toISOString().slice(0, 10);

            // TODO: implement with supabase
            /* const result = await db.getAllAsync(
                `SELECT sku_name, extra_order FROM extra_orders WHERE date = ?`,
                [yesterdayStr]
            ); */
            const result: any[] = [];

            const extraOrdersMap: Record<string, number> = {};
            result.forEach((row: any) => {
                extraOrdersMap[row.sku_name] = row.extra_order;
            });

            return extraOrdersMap;
        } catch (error) {
            console.error('Error getting yesterday extra orders:', error);
            return {};
        }
    }

    // Excel-like navigation: move to next row when Enter is pressed
    function handleEnterPress(rowIndex: number, columnIndex: number) {
        const nextRowIndex = rowIndex + 1;
        if (nextRowIndex < rows.length) {
            // Focus the same column in the next row
            setFocusedCell({ rowIndex: nextRowIndex, columnIndex });
            // Find the next editable cell in the same column
            const nextRowKey = `${nextRowIndex}-${columnIndex}`;
            setTimeout(() => {
                if (gridRefs.current[nextRowKey]) {
                    gridRefs.current[nextRowKey].focus();
                }
            }, 100);
        }
    }

    const [isFinalizing, setIsFinalizing] = useState(false);

    const handleFinalizeOrder = async () => {
        Alert.alert(
            "Finalize Orders?",
            "This will calculate the net balance (Surplus - Previous Balance) and carry it forward to tomorrow. Proceed?",
            [
                { text: "Cancel", style: "cancel" },
                {
                    text: "OK", onPress: async () => {
                        setIsFinalizing(true);
                        try {
                            // Calculate Next Date
                            const d = new Date(date);
                            d.setDate(d.getDate() + 1);
                            const nextDate = toLocalISOString(d);

                            console.log(`Finalizing for ${forDate}, carrying over to ${nextDate}`);

                            // Iterate all rows
                            // Optimization: We rely on real-time sync (handleCellChange) for location values.
                            // We only perform the carry-over calculation here to be fast.
                            const promises = rows.map(async (row) => {
                                const jaliQua = jaliDataRef.current[row.name] || 0;

                                // Calculate Surplus (Remainder)
                                // UPDATED: Use Total Qty - (Total Order * Capacity) to respect Manual Total Order
                                let surplus = 0;
                                if (jaliQua > 0) {
                                    // surplus = (Number(row.total_qty) || 0) % jaliQua; // OLD LOGIC
                                    surplus = (Number(row.total_qty) || 0) - ((Number(row.total_order) || 0) * jaliQua);
                                }

                                // Get Current Previous Balance (Debt/Deduction)
                                const prev = Number(row.previous_balance) || 0;

                                // Calculate Net Next Balance: Surplus from Today - Debt from Yesterday
                                // Example: +6 (Surplus) - 5 (Debt) = 1 (New Balance)
                                // Example: +2 (Surplus) - 5 (Debt) = -3 (New Balance/Debt)
                                const nextBalance = surplus - prev;

                                // Upsert to Next Day's Previous Balance
                                // We always update, even if 0, to ensure correct state for tomorrow
                                return upsertLocationOrderPreviousBalance(nextDate, row.name, nextBalance);
                            });

                            await Promise.all(promises);

                            Alert.alert("Success", "Orders finalized. Net balances carried forward to " + nextDate);

                        } catch (e) {
                            console.error("Finalize Error:", e);
                            Alert.alert("Error", "Failed to finalize orders");
                        } finally {
                            setIsFinalizing(false);
                        }
                    }
                }
            ]
        );
    };

    return (
        <SafeAreaView style={styles.container}>
            {/* Header with Date Picker and OK Button */}
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 10, paddingTop: Platform.OS === 'android' ? 40 : 10, backgroundColor: '#fff', borderBottomWidth: 1, borderColor: '#e2e8f0' }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                    <Text style={{ fontSize: 20, fontWeight: 'bold', color: '#1e293b' }}>ORDERS</Text>
                    <Pressable onPress={() => setShowPicker(true)} style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: '#f1f5f9', padding: 8, borderRadius: 8 }}>
                        <Feather name="calendar" size={16} color="#475569" />
                        <Text style={{ marginLeft: 8, fontWeight: '600', color: '#475569' }}>{date.toLocaleDateString()}</Text>
                    </Pressable>
                </View>

                {/* FINALIZING BUTTON */}
                <Pressable
                    onPress={handleFinalizeOrder}
                    disabled={isFinalizing}
                    style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        backgroundColor: '#10b981',
                        paddingHorizontal: 16,
                        paddingVertical: 10,
                        borderRadius: 8,
                        opacity: isFinalizing ? 0.7 : 1
                    }}
                >
                    {isFinalizing ? (
                        <ActivityIndicator size="small" color="#fff" />
                    ) : (
                        <>
                            <Feather name="check-circle" size={18} color="#fff" style={{ marginRight: 6 }} />
                            <Text style={{ color: '#fff', fontWeight: 'bold' }}>ORDER OK</Text>
                        </>
                    )}
                </Pressable>
            </View>

            {showPicker && (
                <DateTimePicker
                    value={date}
                    mode="date"
                    onChange={(e: any, d?: Date) => {
                        setShowPicker(false);
                        if (d) setDate(d);
                    }}
                />
            )}
            <KeyboardAvoidingView
                style={[styles.gridArea, { marginBottom: 200 }]}
                behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
                keyboardVerticalOffset={Platform.OS === 'ios' ? 0 : 80}
            >
                <ScrollView horizontal bounces={false} style={{ flex: 1 }} contentContainerStyle={{ paddingHorizontal: 12 }}>
                    <View style={styles.sheetContainer}>
                        <GridHeader columns={dynamicColumns} />
                        <View style={{ flex: 1, maxHeight: 400 }}>
                            <ScrollView style={{ flex: 1 }} keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: 300 }}>
                                {rows.map((row, idx) => (
                                    <GridRow
                                        key={row.name + idx}
                                        columns={dynamicColumns}
                                        row={row as any}
                                        rowIndex={idx}
                                        onChange={() => { }} // Deprecated
                                        onCellChange={handleCellChange}
                                        onEnterPress={handleEnterPress}
                                        onRowPress={handleRowSelect}
                                        isSelected={selectedRowIndex === idx}
                                    />
                                ))}
                            </ScrollView>
                        </View>
                        {/* Totals Row */}
                        <View style={styles.totalsRow}>
                            <Text style={[styles.totalsCell, { width: 160, fontWeight: 'bold' }]}>TOTALS</Text>
                            <Text style={[styles.totalsCell, { width: 60, textAlign: 'right', fontWeight: 'bold' }]}>
                                {rows.reduce((sum, row) => sum + (Number(row.previous_balance) || 0), 0)}
                            </Text>
                            <Text style={[styles.totalsCell, { width: 60, textAlign: 'right', fontWeight: 'bold' }]}>
                                {rows.reduce((sum, row) => sum + (Number(row.prabhadevi_1) || 0), 0)}
                            </Text>
                            <Text style={[styles.totalsCell, { width: 60, textAlign: 'right', fontWeight: 'bold' }]}>
                                {rows.reduce((sum, row) => sum + (Number(row.prabhadevi_2) || 0), 0)}
                            </Text>
                            <Text style={[styles.totalsCell, { width: 60, textAlign: 'right', fontWeight: 'bold' }]}>
                                {rows.reduce((sum, row) => sum + (Number(row.parel) || 0), 0)}
                            </Text>
                            <Text style={[styles.totalsCell, { width: 60, textAlign: 'right', fontWeight: 'bold' }]}>
                                {rows.reduce((sum, row) => sum + (Number(row.saat_rasta) || 0), 0)}
                            </Text>
                            <Text style={[styles.totalsCell, { width: 60, textAlign: 'right', fontWeight: 'bold' }]}>
                                {rows.reduce((sum, row) => sum + (Number(row.sea_face) || 0), 0)}
                            </Text>
                            <Text style={[styles.totalsCell, { width: 60, textAlign: 'right', fontWeight: 'bold' }]}>
                                {rows.reduce((sum, row) => sum + (Number(row.worli_bdd) || 0), 0)}
                            </Text>
                            <Text style={[styles.totalsCell, { width: 60, textAlign: 'right', fontWeight: 'bold' }]}>
                                {rows.reduce((sum, row) => sum + (Number(row.worli_mix) || 0), 0)}
                            </Text>
                            <Text style={[styles.totalsCell, { width: 60, textAlign: 'right', fontWeight: 'bold' }]}>
                                {rows.reduce((sum, row) => sum + (Number(row.matunga) || 0), 0)}
                            </Text>
                            <Text style={[styles.totalsCell, { width: 60, textAlign: 'right', fontWeight: 'bold' }]}>
                                {rows.reduce((sum, row) => sum + (Number(row.mahim) || 0), 0)}
                            </Text>
                            <Text style={[styles.totalsCell, { width: 60, textAlign: 'right', fontWeight: 'bold' }]}>
                                {rows.reduce((sum, row) => sum + (Number(row.koli_wada) || 0), 0)}
                            </Text>
                            <Text style={[styles.totalsCell, { width: 60, textAlign: 'right', fontWeight: 'bold', color: '#059669' }]}>
                                {rows.reduce((sum, row) => sum + (Number(row.total_qty) || 0), 0)}
                            </Text>
                            <Text style={[styles.totalsCell, { width: 60, textAlign: 'right', fontWeight: 'bold', color: '#7c3aed' }]}>
                                {rows.reduce((sum, row) => sum + (Number(row.total_order) || 0), 0)}
                            </Text>
                            <Text style={[styles.totalsCell, { width: 80, textAlign: 'center', fontWeight: 'bold' }]}>
                                -
                            </Text>
                        </View>
                    </View>
                </ScrollView>
            </KeyboardAvoidingView>
        </SafeAreaView>
    );
}

export function ApprovalsTab() {
    const db = null; // Removing db context
    const [items, setItems] = useState<any[]>([]);
    const [date, setDate] = useState<Date | null>(new Date());
    const [showPicker, setShowPicker] = useState<boolean>(false);
    const [selectedSubmission, setSelectedSubmission] = useState<any>(null);
    const [approvalData, setApprovalData] = useState<any[]>([]);
    const [showApprovalTable, setShowApprovalTable] = useState(false);
    const [editAdj, setEditAdj] = useState(0);
    const [editCash, setEditCash] = useState(0);
    const [editOnline, setEditOnline] = useState(0);
    const [totals, setTotals] = useState<{ sku: number; mr: number; fr: number; sale: number; amount: number; order: number; remarkLeft: number }>({ sku: 0, mr: 0, fr: 0, sale: 0, amount: 0, order: 0, remarkLeft: 0 });

    async function refresh(d: Date | null = date) {
        const { fetchAllSubmissionsForApproval } = await import('../repositories/submissions');
        const rows = await fetchAllSubmissionsForApproval();
        if (d) {
            const day = d.toISOString().slice(0, 10);
            const filtered = rows.filter(r => r.for_date === day);

            // User Request: "show all the submitted detailed tables like now it is only showin g the most recent .. it should show for todays"
            // So we DO NOT group by location. We show all filtered rows.
            // Sorting by ID desc (newest first)
            const stackedItems = filtered.sort((a, b) => b.id - a.id);
            setItems(stackedItems);

            // compute totals across all submission lines + compare with order_totals
            let skuSum = 0, mrSum = 0, frSum = 0, saleSum = 0, amtSum = 0, orderSum = 0, remarkLeft = 0;
            for (const s of stackedItems) {
                const lines = await fetchSubmissionLines(s.id);
                for (const l of lines) {
                    skuSum += Number(l.sku) || 0; mrSum += Number(l.mr) || 0; frSum += Number(l.fr) || 0; saleSum += Number(l.sale) || 0; amtSum += Number(l.amount) || 0; orderSum += Number(l.ordering) || 0;
                }
            }
            const ordersMap = await fetchOrderTotalsByDate(day);
            const dayTotalQty = Object.values(ordersMap).reduce((a, b) => a + (Number(b) || 0), 0);
            remarkLeft = dayTotalQty - orderSum;
            setTotals({ sku: skuSum, mr: mrSum, fr: frSum, sale: saleSum, amount: amtSum, order: orderSum, remarkLeft });
        } else {
            // For "all dates", also stack by location
            const locationMap = new Map();
            rows.forEach(submission => {
                const location = submission.location || 'No Location';
                const existing = locationMap.get(location);
                if (!existing || new Date(submission.created_at || submission.id) > new Date(existing.created_at || existing.id)) {
                    locationMap.set(location, submission);
                }
            });

            const stackedItems = Array.from(locationMap.values());
            setItems(stackedItems);
            setTotals({ sku: 0, mr: 0, fr: 0, sale: 0, amount: 0, order: 0, remarkLeft: 0 });
        }
    }

    async function loadDetailedApproval(submission: any) {
        const { fetchDetailedSubmissionForApproval } = await import('../repositories/submissions');
        const data = await fetchDetailedSubmissionForApproval(submission.id);
        setApprovalData(data);
        setSelectedSubmission(submission);
        setEditAdj(Number(submission.adjustment) || 0);
        setEditCash(Number(submission.cash) || 0);
        setEditOnline(Number(submission.online) || 0);
        setShowApprovalTable(true);
    }

    async function savePayments(currentAmount: number) {
        if (!selectedSubmission) return;
        try {
            const { updateSubmissionPayments } = await import('../repositories/submissions');
            const totalDue = (currentAmount + (Number(selectedSubmission.previous_balance) || 0)) - editAdj;
            const remaining = totalDue - editCash - editOnline;

            await updateSubmissionPayments(selectedSubmission.id, editCash, editOnline, remaining, editAdj);

            // Update local state to reflect changes without full reload if possible, or just reload list
            const { Alert } = await import('react-native');
            Alert.alert('Success', 'Payments & Adjustment saved');
            await refresh(); // Refresh list to get updated submission header data
        } catch (e) {
            console.error(e);
            const { Alert } = await import('react-native');
            Alert.alert('Error', 'Failed to save payments');
        }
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
                {showPicker ? (
                    <DateTimePicker value={date ?? new Date()} mode="date" onChange={(e: any, d?: Date) => { setShowPicker(false); if (d) setDate(d); }} />
                ) : null}
                <Pressable onPress={async () => {
                    const { Alert } = await import('react-native');
                    Alert.alert('Clear pending?', 'This will permanently delete pending submissions for the selected date (or all dates if none selected).', [
                        { text: 'Cancel', style: 'cancel' },
                        { text: 'OK', style: 'destructive', onPress: async () => { await clearPendingSubmissions(db, date ? date.toISOString().slice(0, 10) : null); setItems([]); await refresh(date || null); } },
                    ]);
                }} style={{ paddingHorizontal: 12, paddingVertical: 8, marginLeft: 8 }}>
                    <Text>Clear</Text>
                </Pressable>
            </View>
            <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: 12 }}>
                {items.map((s) => (
                    <View key={s.id} style={{
                        borderWidth: 1,
                        borderColor: '#e5e7eb',
                        borderRadius: 8,
                        padding: 12,
                        marginBottom: 12,
                        backgroundColor: '#f9fafb'
                    }}>
                        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                            <View>
                                <Text style={{ fontWeight: '600', fontSize: 16 }}>{s.worker}</Text>
                                <Text style={{ color: '#3b82f6', fontSize: 12, fontWeight: '500' }}>{s.location || 'No Location'}</Text>
                            </View>
                            <Text style={{ color: '#6b7280', fontSize: 12 }}>{s.for_date}</Text>
                        </View>
                        <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 8 }}>
                            <Text style={{ fontSize: 12 }}>Amount: ₹{s.total_amount?.toFixed(2) || '0.00'}</Text>
                            <Text style={{ fontSize: 12 }}>Cash: ₹{s.cash || '0.00'}</Text>
                            <Text style={{ fontSize: 12 }}>Online: ₹{s.online || '0.00'}</Text>
                        </View>
                        <Pressable
                            onPress={() => loadDetailedApproval(s)}
                            style={{
                                backgroundColor: '#3b82f6',
                                paddingHorizontal: 12,
                                paddingVertical: 8,
                                borderRadius: 6,
                                alignSelf: 'flex-start'
                            }}
                        >
                            <Text style={{ color: 'white', fontWeight: '500' }}>Open Detailed Table</Text>
                        </Pressable>
                    </View>
                ))}
                {items.length === 0 ? <Text style={{ textAlign: 'center', color: '#6b7280', marginTop: 20 }}>No pending submissions.</Text> : null}
                {items.length > 0 && (
                    <View style={{ marginTop: 12, borderTopWidth: 1, borderColor: '#eee', paddingTop: 12 }}>
                        <Text style={{ fontWeight: '700', marginBottom: 6 }}>Totals for selected date</Text>
                        <Text>SKU: {totals.sku} • MR: {totals.mr} • FR: {totals.fr} • SALE: {totals.sale} • AMOUNT: {totals.amount.toFixed(2)} • ORDER: {totals.order} • REMARK (TotalQty - Submitted): {totals.remarkLeft}</Text>
                    </View>
                )}
            </ScrollView>

            {showApprovalTable && selectedSubmission && (
                <View style={{
                    position: 'absolute',
                    top: 0,
                    left: 0,
                    right: 0,
                    bottom: 0,
                    backgroundColor: 'rgba(0,0,0,0.5)',
                    justifyContent: 'center',
                    alignItems: 'center',
                    zIndex: 1000
                }}>
                    <View style={{
                        backgroundColor: 'white',
                        width: '95%',
                        height: '90%',
                        borderRadius: 12,
                        padding: 16
                    }}>
                        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
                            <View>
                                <Text style={{ fontSize: 18, fontWeight: '600' }}>Detailed Approval Review</Text>
                                <Text style={{ fontSize: 14, color: '#6b7280' }}>{selectedSubmission.worker} • {selectedSubmission.for_date}</Text>
                            </View>
                            <Pressable
                                onPress={() => setShowApprovalTable(false)}
                                style={{ padding: 8, backgroundColor: '#ef4444', borderRadius: 6 }}
                            >
                                <Text style={{ color: 'white' }}>Close</Text>
                            </Pressable>
                        </View>

                        <ScrollView horizontal style={{ flex: 1 }} bounces={false}>
                            <View style={{ minWidth: 1200 }}>
                                <GridHeader columns={[
                                    { key: 'sku_name', title: 'SKU Name', width: 100 },
                                    { key: 'sku', title: 'SKU', width: 60, align: 'right' as const },
                                    { key: 'mr', title: 'MR', width: 60, align: 'right' as const },
                                    { key: 'fr', title: 'FR', width: 60, align: 'right' as const },
                                    { key: 'sale', title: 'SALE', width: 60, align: 'right' as const },
                                    { key: 'mr_value', title: 'MR VALUE', width: 80, align: 'right' as const },
                                    { key: 'fr_value', title: 'FR VALUE', width: 80, align: 'right' as const },
                                    { key: 'sale_amount', title: 'SALE AMOUNT', width: 100, align: 'right' as const },
                                    { key: 'db_comm_value', title: 'DB COMM', width: 90, align: 'right' as const },
                                    { key: 'self_comm_value', title: 'SELF COMM', width: 90, align: 'right' as const },
                                    { key: 'percentage', title: '%', width: 60, align: 'right' as const },
                                    { key: 'order_qty', title: 'ORDER', width: 60, align: 'right' as const }
                                ]} />
                                <ScrollView style={{ maxHeight: 500 }} nestedScrollEnabled>
                                    {approvalData.map((row, idx) => (
                                        <GridRow
                                            key={idx}
                                            columns={[
                                                { key: 'sku_name', title: 'SKU Name', width: 100, editable: false },
                                                { key: 'sku', title: 'SKU', width: 60, align: 'right' as const, editable: false },
                                                { key: 'mr', title: 'MR', width: 60, align: 'right' as const, editable: false },
                                                { key: 'fr', title: 'FR', width: 60, align: 'right' as const, editable: false },
                                                { key: 'sale', title: 'SALE', width: 60, align: 'right' as const, editable: false },
                                                { key: 'mr_value', title: 'MR VALUE', width: 80, align: 'right' as const, editable: false },
                                                { key: 'fr_value', title: 'FR VALUE', width: 80, align: 'right' as const, editable: false },
                                                { key: 'sale_amount', title: 'SALE AMOUNT', width: 100, align: 'right' as const, editable: false },
                                                { key: 'db_comm_value', title: 'DB COMM', width: 90, align: 'right' as const, editable: false },
                                                { key: 'self_comm_value', title: 'SELF COMM', width: 90, align: 'right' as const, editable: false },
                                                { key: 'percentage', title: '%', width: 60, align: 'right' as const, editable: false },
                                                { key: 'order_qty', title: 'ORDER', width: 60, align: 'right' as const, editable: false }
                                            ]}
                                            row={row}
                                            rowIndex={idx}
                                            onChange={() => { }}
                                        />
                                    ))}
                                    {/* Totals Row */}
                                    {(() => {
                                        const totalVals = approvalData.reduce((acc, row) => ({
                                            sku: acc.sku + (Number(row.sku) || 0),
                                            mr: acc.mr + (Number(row.mr) || 0),
                                            fr: acc.fr + (Number(row.fr) || 0),
                                            sale: acc.sale + (Number(row.sale) || 0),
                                            mr_value: acc.mr_value + (Number(row.mr_value) || 0),
                                            fr_value: acc.fr_value + (Number(row.fr_value) || 0),
                                            sale_amount: acc.sale_amount + (Number(row.sale_amount) || 0),
                                            db_comm_value: acc.db_comm_value + (Number(row.db_comm_value) || 0),
                                            self_comm_value: acc.self_comm_value + (Number(row.self_comm_value) || 0),
                                            order_qty: acc.order_qty + (Number(row.order_qty) || 0),
                                        }), { sku: 0, mr: 0, fr: 0, sale: 0, mr_value: 0, fr_value: 0, sale_amount: 0, db_comm_value: 0, self_comm_value: 0, order_qty: 0 });

                                        const totalPercentage = totalVals.sale_amount !== 0 ? ((totalVals.mr_value * 100) / totalVals.sale_amount).toFixed(2) : '0.00';

                                        // Payment Calcs
                                        const TA = totalVals.sale_amount;
                                        const PB = Number(selectedSubmission.previous_balance) || 0;
                                        const sum = TA + PB;
                                        const AD = editAdj;
                                        const totalDue = sum - AD;
                                        const CA = editCash;
                                        const ON = editOnline;
                                        const bal = totalDue - (CA + ON);

                                        return (
                                            <View>
                                                <View style={{ flexDirection: 'row', backgroundColor: '#f3f4f6', borderTopWidth: 2, borderColor: '#e5e7eb', height: 40, alignItems: 'center' }}>
                                                    <Text style={{ width: 100, paddingHorizontal: 8, fontWeight: '700', fontSize: 13, color: '#374151' }}>TOTAL</Text>
                                                    <Text style={{ width: 60, textAlign: 'right', paddingHorizontal: 8, fontWeight: '700', fontSize: 13, color: '#374151' }}>{totalVals.sku}</Text>
                                                    <Text style={{ width: 60, textAlign: 'right', paddingHorizontal: 8, fontWeight: '700', fontSize: 13, color: '#374151' }}>{totalVals.mr}</Text>
                                                    <Text style={{ width: 60, textAlign: 'right', paddingHorizontal: 8, fontWeight: '700', fontSize: 13, color: '#374151' }}>{totalVals.fr}</Text>
                                                    <Text style={{ width: 60, textAlign: 'right', paddingHorizontal: 8, fontWeight: '700', fontSize: 13, color: '#374151' }}>{totalVals.sale}</Text>
                                                    <Text style={{ width: 80, textAlign: 'right', paddingHorizontal: 8, fontWeight: '700', fontSize: 13, color: '#374151' }}>{totalVals.mr_value.toFixed(2)}</Text>
                                                    <Text style={{ width: 80, textAlign: 'right', paddingHorizontal: 8, fontWeight: '700', fontSize: 13, color: '#374151' }}>{totalVals.fr_value.toFixed(2)}</Text>
                                                    <Text style={{ width: 100, textAlign: 'right', paddingHorizontal: 8, fontWeight: '700', fontSize: 13, color: '#059669' }}>{TA.toFixed(2)}</Text>
                                                    <Text style={{ width: 90, textAlign: 'right', paddingHorizontal: 8, fontWeight: '700', fontSize: 13, color: '#374151' }}>{totalVals.db_comm_value.toFixed(2)}</Text>
                                                    <Text style={{ width: 90, textAlign: 'right', paddingHorizontal: 8, fontWeight: '700', fontSize: 13, color: '#374151' }}>{totalVals.self_comm_value.toFixed(2)}</Text>
                                                    <Text style={{ width: 60, textAlign: 'right', paddingHorizontal: 8, fontWeight: '700', fontSize: 13, color: '#6b7280' }}>{totalPercentage}%</Text>
                                                    <Text style={{ width: 60, textAlign: 'right', paddingHorizontal: 8, fontWeight: '700', fontSize: 13, color: '#374151' }}>{totalVals.order_qty}</Text>
                                                </View>

                                                <View style={{ marginTop: 20, alignItems: 'flex-end', paddingRight: 20, paddingBottom: 40 }}>
                                                    <View style={{ width: 300, gap: 4 }}>
                                                        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                                                            <Text style={{ fontWeight: '600', width: 60 }}>PRE.</Text>
                                                            <Text style={{ width: 100, textAlign: 'right', borderBottomWidth: 1, borderColor: '#ccc' }}>{PB.toFixed(2)}</Text>
                                                        </View>
                                                        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                                                            <Text style={{ fontWeight: '600', width: 60 }}>TA</Text>
                                                            <Text style={{ width: 100, textAlign: 'right', borderBottomWidth: 1, borderColor: '#ccc' }}>{TA.toFixed(2)}</Text>
                                                        </View>
                                                        <View style={{ flexDirection: 'row', justifyContent: 'flex-end', marginTop: 4 }}>
                                                            <Text style={{ fontWeight: '700', fontSize: 16 }}>{(sum).toFixed(2)}</Text>
                                                        </View>
                                                        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 4 }}>
                                                            <Text style={{ fontWeight: '600', width: 60 }}>ADJ</Text>
                                                            <TextInput
                                                                value={String(editAdj)}
                                                                onChangeText={(t) => setEditAdj(Number(t) || 0)}
                                                                keyboardType="numeric"
                                                                style={{ width: 100, textAlign: 'right', borderWidth: 1, borderColor: '#ccc', borderRadius: 4, padding: 4 }}
                                                            />
                                                        </View>
                                                        <View style={{ flexDirection: 'row', justifyContent: 'flex-end', marginTop: 4 }}>
                                                            <Text style={{ fontWeight: '700', fontSize: 16 }}>{(totalDue).toFixed(2)}</Text>
                                                        </View>
                                                        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 4 }}>
                                                            <Text style={{ fontWeight: '600', width: 60 }}>CASH</Text>
                                                            <TextInput
                                                                value={String(editCash)}
                                                                onChangeText={(t) => { const v = Number(t) || 0; setEditCash(v); setEditOnline(Math.max(totalDue - v, 0)); }}
                                                                keyboardType="numeric"
                                                                style={{ width: 100, textAlign: 'right', borderWidth: 1, borderColor: '#ccc', borderRadius: 4, padding: 4 }}
                                                            />
                                                        </View>
                                                        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                                                            <Text style={{ fontWeight: '600', width: 60 }}>ONLINE</Text>
                                                            <TextInput
                                                                value={String(editOnline)}
                                                                onChangeText={(t) => { const v = Number(t) || 0; setEditOnline(v); setEditCash(Math.max(totalDue - v, 0)); }}
                                                                keyboardType="numeric"
                                                                style={{ width: 100, textAlign: 'right', borderWidth: 1, borderColor: '#ccc', borderRadius: 4, padding: 4 }}
                                                            />
                                                        </View>
                                                        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 8, borderTopWidth: 2, borderColor: '#333', paddingTop: 4 }}>
                                                            <Text style={{ fontWeight: '700', width: 60 }}>BAL.</Text>
                                                            <Text style={{ width: 100, textAlign: 'right', fontWeight: '700', fontSize: 16 }}>{bal.toFixed(2)}</Text>
                                                        </View>

                                                        <Pressable
                                                            onPress={() => savePayments(TA)}
                                                            style={{ marginTop: 16, backgroundColor: '#0ea5e9', padding: 8, borderRadius: 6, alignItems: 'center' }}
                                                        >
                                                            <Text style={{ color: 'white', fontWeight: '600' }}>Save Payments</Text>
                                                        </Pressable>
                                                    </View>
                                                </View>
                                            </View>
                                        );
                                    })()}
                                </ScrollView>
                            </View>
                        </ScrollView>
                    </View>
                </View>
            )}
        </SafeAreaView>
    );
}

function ApprovalBlock({ submission }: { submission: any }) {

    const [rows, setRows] = useState<any[]>(() => DEFAULT_SKUS.map((name) => ({ name, sku: 0, mr: 0, fr: 0, delb_rate: 0, sale: 0, amount: 0, ordering: '' })));
    const [cash, setCash] = useState<number>(Number(submission.cash) || 0);
    const [online, setOnline] = useState<number>(Number(submission.online) || 0);
    const totalAmount = useMemo(() => rows.reduce((s, r) => s + (Number(r.amount) || 0), 0), [rows]);
    const totalDue = Number(submission.total_due) || (Number(submission.previous_balance) || 0) + totalAmount;
    const remaining = totalDue - cash - online;

    useEffect(() => {
        (async () => {
            const lines = await fetchSubmissionLines(submission.id);
            const map: Record<string, any> = {};
            for (const name of DEFAULT_SKUS) map[name] = { name, sku: 0, mr: 0, fr: 0, delb_rate: 0, sale: 0, amount: 0, ordering: '' };
            for (const l of lines) {
                map[l.name] = {
                    name: l.name,
                    sku: l.sku ?? 0,
                    mr: l.mr ?? 0,
                    fr: l.fr ?? 0,
                    delb_rate: l.delb_rate ?? 0,
                    sale: l.sale ?? 0,
                    amount: l.amount ?? 0,
                    ordering: l.ordering ?? '',
                };
            }
            setRows(Object.values(map));
        })();
    }, [submission?.id]);

    function updateRow(idx: number, key: string, text: string) {
        setRows((prev) => {
            const next = [...prev];
            const r: any = { ...next[idx] };
            if (['sku', 'mr', 'fr', 'delb_rate'].includes(key)) {
                r[key] = Number(text) || 0;
            } else {
                r[key] = text;
            }
            r.sale = (Number(r.sku) || 0) - (Number(r.mr) || 0);
            r.amount = r.sale * (Number(r.delb_rate) || 0);
            next[idx] = r;
            return next;
        });
    }

    async function saveAll() {
        for (const r of rows) {
            await upsertSubmissionLineFull(submission.id, { name: r.name, sku: r.sku, mr: r.mr, fr: r.fr, delb_rate: r.delb_rate, sale: r.sale, amount: r.amount, ordering: r.ordering });
        }
        await updateSubmissionTotals(submission.id, { sku: rows.reduce((s, r) => s + (r.sku || 0), 0), mr: rows.reduce((s, r) => s + (r.mr || 0), 0), fr: rows.reduce((s, r) => s + (r.fr || 0), 0), sale: rows.reduce((s, r) => s + (r.sale || 0), 0), amount: totalAmount });
        await updateSubmissionPayments(submission.id, cash, online, remaining);
    }

    return (
        <View style={{ backgroundColor: '#fff', borderWidth: 1, borderColor: '#d1d5db', borderRadius: 12, overflow: 'hidden' }}>
            <View style={{ padding: 12, borderBottomWidth: 1, borderColor: '#eee', flexDirection: 'row', justifyContent: 'space-between' }}>
                <Text style={{ fontWeight: '600' }}>{submission.worker} • {submission.for_date}</Text>
                <View style={{ flexDirection: 'row', gap: 8 }}>
                    <Pressable onPress={async () => { await saveAll(); }} style={{ paddingHorizontal: 12, paddingVertical: 8, backgroundColor: '#0ea5e9', borderRadius: 8 }}><Text style={{ color: 'white' }}>Save</Text></Pressable>
                    <Pressable onPress={async () => { await saveAll(); await approveSubmission(submission.id); }} style={{ paddingHorizontal: 12, paddingVertical: 8, backgroundColor: '#10b981', borderRadius: 8 }}><Text style={{ color: 'white' }}>Approve</Text></Pressable>
                </View>
            </View>
            <ScrollView horizontal bounces={false}>
                <View style={{ minWidth: 1000 }}>
                    <GridHeader columns={[
                        { key: 'name', title: 'SKU', width: 80 },
                        { key: 'sku', title: 'SKU', width: 50, align: 'right' as const },
                        { key: 'mr', title: 'MR', width: 50, align: 'right' as const },
                        { key: 'fr', title: 'FR', width: 50, align: 'right' as const },
                        { key: 'delb_rate', title: 'RATE', width: 60, align: 'right' as const },
                        { key: 'sale', title: 'SALE', width: 50, align: 'right' as const },
                        { key: 'amount', title: 'AMT', width: 60, align: 'right' as const },
                        { key: 'ordering', title: 'ORD', width: 50, align: 'right' as const },
                    ]} />
                    <ScrollView style={{ maxHeight: 360 }}>
                        {rows.map((r, idx) => (
                            <GridRow key={r.name + idx} columns={[
                                { key: 'name', title: 'SKU', width: 80, editable: false },
                                { key: 'sku', title: 'SKU', width: 50, align: 'right' as const, keyboard: 'numeric' as const },
                                { key: 'mr', title: 'MR', width: 50, align: 'right' as const, keyboard: 'numeric' as const },
                                { key: 'fr', title: 'FR', width: 50, align: 'right' as const, keyboard: 'numeric' as const },
                                { key: 'delb_rate', title: 'RATE', width: 60, align: 'right' as const, keyboard: 'numeric' as const },
                                { key: 'sale', title: 'SALE', width: 50, align: 'right' as const, keyboard: 'numeric' as const },
                                { key: 'amount', title: 'AMT', width: 60, align: 'right' as const, keyboard: 'numeric' as const },
                                { key: 'ordering', title: 'ORD', width: 50, align: 'right' as const, keyboard: 'numeric' as const },
                            ]} row={r as any} onChange={(k, v) => updateRow(idx, k, v)} />
                        ))}
                    </ScrollView>
                </View>
            </ScrollView>
            <View style={{ padding: 12, borderTopWidth: 1, borderColor: '#eee' }}>
                <Text style={{ fontWeight: '600', marginBottom: 8 }}>Payments</Text>
                <View style={{ flexDirection: 'row', gap: 12 }}>
                    <View style={{ flex: 1 }}><LabeledInput label="Today's Amount" value={String(totalAmount.toFixed(2))} editable={false} /></View>
                    <View style={{ flex: 1 }}><LabeledInput label="Cash" value={String(cash)} keyboardType="numeric" onChangeText={(t) => { const n = Number(t) || 0; setCash(n); setOnline(Math.max(totalAmount - n, 0)); }} /></View>
                    <View style={{ flex: 1 }}><LabeledInput label="Online" value={String(online)} keyboardType="numeric" onChangeText={(t) => { const n = Number(t) || 0; setOnline(n); setCash(Math.max(totalAmount - n, 0)); }} /></View>
                    <View style={{ flex: 1 }}><LabeledInput label="Remaining" value={String((totalDue - cash - online).toFixed(2))} editable={false} /></View>
                </View>
            </View>
        </View>
    );
}

export function PaymentsTab() {

    const [items, setItems] = useState<any[]>([]);
    const [date, setDate] = useState<Date | null>(null);
    const [showPicker, setShowPicker] = useState<boolean>(false);
    async function refresh(d: Date | null = date) {
        const rows = await fetchPendingSubmissions();
        if (d) {
            const day = d.toISOString().slice(0, 10);
            const filtered = rows.filter(r => r.for_date === day);

            // Group by location and keep only the most recent submission for each location
            const locationMap = new Map();
            filtered.forEach(submission => {
                const location = submission.location || 'No Location';
                const existing = locationMap.get(location);
                if (!existing || new Date(submission.created_at || submission.id) > new Date(existing.created_at || existing.id)) {
                    locationMap.set(location, submission);
                }
            });

            const stackedItems = Array.from(locationMap.values());
            setItems(stackedItems);
        } else {
            // For "all dates", also stack by location
            const locationMap = new Map();
            rows.forEach(submission => {
                const location = submission.location || 'No Location';
                const existing = locationMap.get(location);
                if (!existing || new Date(submission.created_at || submission.id) > new Date(existing.created_at || existing.id)) {
                    locationMap.set(location, submission);
                }
            });

            const stackedItems = Array.from(locationMap.values());
            setItems(stackedItems);
        }
    }
    useEffect(() => { void refresh(null); }, []);
    useEffect(() => { void refresh(date); }, [date]);
    return (
        <SafeAreaView style={{ flex: 1, backgroundColor: '#fff' }}>
            <View style={{ padding: 16, borderBottomWidth: 1, borderColor: '#eee', flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                <Text style={{ fontSize: 16, fontWeight: '600' }}>Payments</Text>
                <Pressable onPress={() => setShowPicker(true)} style={{ paddingHorizontal: 12, paddingVertical: 8, borderWidth: 1, borderColor: '#cbd5e1', borderRadius: 999 }}>
                    <Text>{date ? date.toLocaleDateString() : 'All dates'}</Text>
                </Pressable>
                {showPicker ? (
                    <DateTimePicker value={date ?? new Date()} mode="date" onChange={(e: any, d?: Date) => { setShowPicker(false); if (d) setDate(d); }} />
                ) : null}
                <Pressable onPress={async () => {
                    const { Alert } = await import('react-native');
                    Alert.alert('Clear pending?', 'This will permanently delete pending submissions for the selected date (or all dates if none selected).', [
                        { text: 'Cancel', style: 'cancel' },
                        { text: 'OK', style: 'destructive', onPress: async () => { await clearPendingSubmissions(date ? date.toISOString().slice(0, 10) : null); setItems([]); await refresh(date || null); } },
                    ]);
                }} style={{ paddingHorizontal: 12, paddingVertical: 8, marginLeft: 8 }}>
                    <Text>Clear</Text>
                </Pressable>
            </View>
            <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: 16, gap: 12 }}>
                {items.map((s) => (
                    <View key={s.id} style={{ borderWidth: 1, borderColor: '#e5e7eb', borderRadius: 12, padding: 12, backgroundColor: '#fff' }}>
                        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                            <View>
                                <Text style={{ fontWeight: '600', fontSize: 16 }}>{s.worker}</Text>
                                <Text style={{ color: '#3b82f6', fontSize: 12, fontWeight: '500' }}>{s.location || 'No Location'}</Text>
                            </View>
                            <Text style={{ color: '#6b7280', fontSize: 12 }}>{s.for_date}</Text>
                        </View>
                        <Text>Total: {s.total_amount}</Text>
                        <View style={{ flexDirection: 'row', gap: 12, marginTop: 8 }}>
                            <View style={{ flex: 1 }}>
                                <LabeledInput label="Cash" value={String(s.cash)} keyboardType="numeric" onChangeText={(t) => {
                                    const n = Number(t) || 0; const online = Math.max((s.total_amount ?? 0) - n, 0); s.cash = n; s.online = online; s.remaining_due = (s.total_due ?? 0) - n - online; setItems([...items]);
                                }} style={{ height: 40, fontSize: 14 }} />
                            </View>
                            <View style={{ flex: 1 }}>
                                <LabeledInput label="Online" value={String(s.online)} keyboardType="numeric" onChangeText={(t) => {
                                    const n = Number(t) || 0; const cash = Math.max((s.total_amount ?? 0) - n, 0); s.online = n; s.cash = cash; s.remaining_due = (s.total_due ?? 0) - cash - n; setItems([...items]);
                                }} style={{ height: 40, fontSize: 14 }} />
                            </View>
                        </View>
                        <Text style={{ marginTop: 6 }}>Remaining: {s.remaining_due ?? 0}</Text>
                        <View style={{ flexDirection: 'row', gap: 8, marginTop: 8 }}>
                            <Pressable onPress={async () => { await updateSubmissionPayments(s.id, Number(s.cash) || 0, Number(s.online) || 0, Number(s.remaining_due) || 0); }} style={{ paddingHorizontal: 12, paddingVertical: 8, backgroundColor: '#0ea5e9', borderRadius: 8 }}>
                                <Text style={{ color: 'white' }}>Save</Text>
                            </Pressable>
                            <Pressable onPress={async () => { await approveSubmission(s.id); await refresh(); }} style={{ paddingHorizontal: 12, paddingVertical: 8, backgroundColor: '#10b981', borderRadius: 8 }}>
                                <Text style={{ color: 'white' }}>Approve</Text>
                            </Pressable>
                        </View>
                    </View>
                ))}
                {items.length === 0 ? <Text>No pending payments.</Text> : null}
            </ScrollView>
        </SafeAreaView>
    );
}

const Tab = createBottomTabNavigator();

export default function Admin() {

    const [pendingCount, setPendingCount] = useState<number>(0);
    async function refreshBadge() {
        const c = await fetchPendingCount();
        setPendingCount(c);
    }
    useEffect(() => { void refreshBadge(); }, []);
    useEffect(() => { (async () => { const today = new Date().toISOString().slice(0, 10); await expireOldPending(today); })(); }, []);
    return (
        <NavigationContainer>
            <Tab.Navigator screenOptions={{ headerShown: false, tabBarActiveTintColor: '#0ea5e9', tabBarStyle: { backgroundColor: '#fff' } }}>
                <Tab.Screen name="Main" component={AdminMain} />
                <Tab.Screen name="Approval Data" component={ApprovalsTab} options={{ tabBarBadge: pendingCount || undefined }} />
                <Tab.Screen name="Approval Payment" component={PaymentsTab} options={{ tabBarBadge: pendingCount || undefined }} />
                <Tab.Screen name="Orders" component={AdminOrders} />
                <Tab.Screen name="Rates & Sequence" component={RatesSequenceTab} />
                <Tab.Screen name="Total" component={TotalsTab} />
                <Tab.Screen name="Reporting" component={ReportingTab} />
                <Tab.Screen name="Settings" component={SettingsTab} />
                <Tab.Screen name="Workers" component={WorkersTab} />
                <Tab.Screen name="Ranking" component={RankingTab} />
            </Tab.Navigator>
        </NavigationContainer>
    );
}

function RatesSequenceTab() {

    const [workers, setWorkers] = useState<Array<{ id: number; label: string }>>([]);
    const [selectedWorker, setSelectedWorker] = useState<number | null>(null);
    const [isApplyAll, setIsApplyAll] = useState<boolean>(false);
    const [rates, setRates] = useState<Record<string, number>>({});
    const [seq, setSeq] = useState<Array<{ name: string; seq: number }>>([]);
    const [mrpData, setMrpData] = useState<Record<number, Record<string, number>>>({});
    const [dbData, setDbData] = useState<Record<number, Record<string, number>>>({});
    const [awData, setAwData] = useState<Record<number, Record<string, number>>>({});
    const gridRefs = useRef<{ [key: string]: any }>({});
    const mainScrollRef = useRef<ScrollView>(null);
    const extraScrollRef = useRef<ScrollView>(null);
    const isScrolling = useRef<boolean>(false);
    const [loading, setLoading] = useState(true);

    const [mainTableData, setMainTableData] = useState<Record<string, MainTableData>>({});
    const [applyAllRates, setApplyAllRates] = useState<Record<string, number>>({});

    const userScrollOwner = useRef<'main' | 'extra' | null>(null);

    // Synchronized scrolling handlers
    const handleMainScroll = (event: any) => {
        if (userScrollOwner.current !== 'main') return;
        const scrollX = event.nativeEvent.contentOffset.x;
        if (extraScrollRef.current) {
            extraScrollRef.current.scrollTo({ x: scrollX, animated: false });
        }
    };

    const handleExtraScroll = (event: any) => {
        if (userScrollOwner.current !== 'extra') return;
        const scrollX = event.nativeEvent.contentOffset.x;
        if (mainScrollRef.current) {
            mainScrollRef.current.scrollTo({ x: scrollX, animated: false });
        }
    };

    useEffect(() => {
        (async () => {
            setLoading(true);
            const w = await getWorkers();
            setWorkers(w);
            if (w.length > 0) {
                setSelectedWorker(w[0]?.id ?? null);
                setIsApplyAll(false);
            }
            setSeq(await getSkuSequence());
            // Load Main Table Data (Jali, etc)
            const mtd = await loadMainTableData();

            // Populate "Opening" (previous_qua) from Yesterday's Remark Plus Data
            try {
                const yesterdayData = await getYesterdayRemarkPlusData();
                if (yesterdayData && Object.keys(yesterdayData).length > 0) {
                    // Update mtd with yesterday's values
                    Object.keys(mtd).forEach(key => {
                        if (yesterdayData[key] !== undefined) {
                            mtd[key].previous_qua = yesterdayData[key];
                        }
                    });

                    // Also ensure any SKUs in yesterdayData that aren't in mtd are handled (optional, but good for completeness)
                    // For now, we assume mtd has all SKUs.
                }
            } catch (err) {
                console.error('Error loading yesterday data:', err);
            }

            setMainTableData(mtd);
            // Loading will be set to false in the next effect when data is loaded
        })();
    }, []);

    useEffect(() => {
        (async () => {
            setLoading(true);
            if (isApplyAll) {
                // When switching TO "Apply All", restore cached Apply All rates
                // We do NOT clear mrpData/dbData/awData for [-1] here, so they persist in memory
                setRates(applyAllRates);
                // Ensure the -1 key exists in other data structures if not present
                setDbData(prev => ({ ...prev, [-1]: prev[-1] || {} }));
                setMrpData(prev => ({ ...prev, [-1]: prev[-1] || {} }));
                setAwData(prev => ({ ...prev, [-1]: prev[-1] || {} }));
            } else if (selectedWorker != null) {
                // If we were in Apply All, we might want to save current rates to cache?
                // Actually, onChange logic already updates applyAllRates if isApplyAll is true.
                // So here we just load the worker's data.

                const r = await getWorkerRates(selectedWorker);
                setRates(r);

                // Load existing DB rates
                const dbRates = await getWorkerDbRates(selectedWorker);
                setDbData(prev => ({
                    ...prev,
                    [selectedWorker]: dbRates
                }));

                // Load existing MRP
                const mrp = await getWorkerMrp(selectedWorker);
                setMrpData(prev => ({
                    ...prev,
                    [selectedWorker]: mrp
                }));

                // Load existing AW Rates
                const aw = await getWorkerAwRates(selectedWorker);
                setAwData(prev => ({
                    ...prev,
                    [selectedWorker]: aw
                }));
            }
            setLoading(false);
        })();
    }, [selectedWorker, isApplyAll]);

    // Partition SKUs into main (up to M PIZZA 150) and extra products - same as main table
    const mPizzaIndex = DEFAULT_SKUS.findIndex((n) => n === 'M PIZZA 150');
    const mainSkuNames = mPizzaIndex >= 0 ? DEFAULT_SKUS.slice(0, mPizzaIndex + 1) : DEFAULT_SKUS;
    const extraSkuNames = mPizzaIndex >= 0 ? DEFAULT_SKUS.slice(mPizzaIndex + 1) : [];

    const orderedNames = useMemo(() => {
        const withSeq = seq
            .filter((s) => typeof s?.seq === 'number')
            .sort((a, b) => (a.seq || 0) - (b.seq || 0))
            .map((s) => s.name)
            .filter((name) => DEFAULT_SKUS.includes(name)); // Only include SKUs that are in DEFAULT_SKUS
        const missing = DEFAULT_SKUS.filter((n) => !withSeq.includes(n));
        return [...withSeq, ...missing];
    }, [seq]);

    // Split into main and extra SKUs
    const mainOrderedNames = orderedNames.filter(name => mainSkuNames.includes(name));
    const extraOrderedNames = orderedNames.filter(name => extraSkuNames.includes(name));

    async function saveAll() {
        try {
            if (isApplyAll) {
                // Apply rates to all workers (overwrite existing rates when in Apply All mode)
                const workerIds = workers.map(w => w.id);
                const applyAllDbData = dbData[-1] || {};

                console.log('[Apply All] Rates to apply:', rates);
                console.log('[Apply All] DB Rates to apply:', applyAllDbData);

                for (const name of DEFAULT_SKUS) {
                    // Apply retail rate if it exists in the rates object (even if 0)
                    if (name in rates) {
                        const rate = rates[name] ?? 0;
                        console.log(`[Apply All] Applying retail rate for ${name}: ${rate} to ${workerIds.length} workers`);
                        await applyRateToAllWorkers(workerIds, name, rate, false); // false = overwrite existing
                    }

                    // Apply DB rate if it exists in the applyAllDbData object (even if 0)
                    if (name in applyAllDbData) {
                        const dbRate = applyAllDbData[name] ?? 0;
                        console.log(`[Apply All] Applying DB rate for ${name}: ${dbRate} to ${workerIds.length} workers`);
                        await applyDbRateToAllWorkers(workerIds, name, dbRate, false); // false = overwrite existing
                    }

                    // Apply MRP if it exists in mrpData[-1]
                    const applyAllMrpData = mrpData[-1] || {};
                    if (name in applyAllMrpData) {
                        const mrp = applyAllMrpData[name] ?? 0;
                        await applyMrpToAllWorkers(workerIds, name, mrp, false);
                    }

                    // Apply AW Rate if it exists in awData[-1]
                    const applyAllAwData = awData[-1] || {};
                    if (name in applyAllAwData) {
                        const aw = applyAllAwData[name] ?? 0;
                        await applyAwRateToAllWorkers(workerIds, name, aw, false);
                    }
                }
            } else if (selectedWorker != null) {
                for (const name of DEFAULT_SKUS) {
                    const rate = rates[name] ?? 0;
                    await setWorkerRate(selectedWorker, name, rate);

                    // Save DB rate to database
                    const dbRate = dbData[selectedWorker]?.[name] ?? 0;
                    await setWorkerDbRate(selectedWorker, name, dbRate);

                    // Save MRP to database
                    const mrp = mrpData[selectedWorker]?.[name] ?? 0;
                    await setWorkerMrp(selectedWorker, name, mrp);

                    // Save AW Rate to database
                    const aw = awData[selectedWorker]?.[name] ?? 0;
                    await setWorkerAwRate(selectedWorker, name, aw);
                }
            }
            // Persist sequence for every SKU in the current ordered list
            let i = 1;
            for (const name of orderedNames) {
                const s = seq.find((x) => x.name === name);
                const seqNum = s?.seq ?? i;
                await setSkuSequence(name, seqNum);
                i += 1;
            }

            // Save MainTableData (Jali)
            const mainTableDataArray = Object.values(mainTableData);
            if (mainTableDataArray.length > 0) {
                await saveAllMainTableData(mainTableDataArray);
            }

            // Refresh from DB so UI reflects the new order
            setSeq(await getSkuSequence());

            // Show success message
            const { Alert } = require('react-native');
            Alert.alert('Success', isApplyAll ? 'Rates applied to all workers successfully!' : 'Rates, Sequence and Master Data saved successfully!');
        } catch (error) {
            console.error('Error saving rates:', error);
            const { Alert } = require('react-native');
            Alert.alert('Error', 'Failed to save rates. Please try again.');
        }
    }

    return (
        <SafeAreaView style={{ flex: 1, backgroundColor: '#fff' }}>
            <View style={{ padding: 44, borderBottomWidth: 1, borderColor: '#eee', flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                <Text style={{ fontSize: 16, fontWeight: '600' }}>Master Data & Rates</Text>
                <View style={{ flexDirection: 'row', gap: 8 }}>
                    <Pressable
                        onPress={() => {
                            console.log('Save button pressed');
                            saveAll();
                        }}
                        style={{
                            paddingHorizontal: 16,
                            paddingVertical: 12,
                            backgroundColor: '#0ea5e9',
                            borderRadius: 8,
                            minWidth: 80,
                            alignItems: 'center',
                            justifyContent: 'center'
                        }}
                    >
                        <Text style={{ color: 'white', fontWeight: '600' }}>Save</Text>
                    </Pressable>
                </View>
            </View>
            <KeyboardAvoidingView
                style={{ flex: 1 }}
                behavior={Platform.OS === 'ios' ? 'padding' : undefined}
                keyboardVerticalOffset={Platform.OS === 'ios' ? 0 : 20}
            >
                {loading ? (
                    <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center' }}>
                        <ActivityIndicator size="large" color="#0ea5e9" />
                        <Text style={{ marginTop: 16, color: '#64748b' }}>Loading rates...</Text>
                    </View>
                ) : (
                    <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: 12, gap: 16 }}>
                        <View style={{ borderWidth: 1, borderColor: '#e5e7eb', borderRadius: 12, padding: 12 }}>
                            <Text style={{ fontWeight: '600', marginBottom: 8 }}>Select Worker</Text>
                            <ScrollView horizontal contentContainerStyle={{ gap: 8 }}>
                                <Pressable
                                    onPress={() => {
                                        setIsApplyAll(true);
                                        setSelectedWorker(null);
                                    }}
                                    style={{
                                        paddingHorizontal: 12,
                                        paddingVertical: 8,
                                        borderRadius: 999,
                                        borderWidth: 1,
                                        borderColor: isApplyAll ? '#10b981' : '#cbd5e1',
                                        backgroundColor: isApplyAll ? '#d1fae5' : '#fff'
                                    }}
                                >
                                    <Text style={{ color: isApplyAll ? '#065f46' : '#0f172a', fontWeight: isApplyAll ? '700' : '400' }}>Apply All</Text>
                                </Pressable>
                                {workers.map((w) => (
                                    <Pressable
                                        key={w.id}
                                        onPress={() => {
                                            setSelectedWorker(w.id);
                                            setIsApplyAll(false);
                                        }}
                                        style={{
                                            paddingHorizontal: 12,
                                            paddingVertical: 8,
                                            borderRadius: 999,
                                            borderWidth: 1,
                                            borderColor: selectedWorker === w.id && !isApplyAll ? '#0ea5e9' : '#cbd5e1',
                                            backgroundColor: selectedWorker === w.id && !isApplyAll ? '#e0f2fe' : '#fff'
                                        }}
                                    >
                                        <Text style={{ color: '#0f172a' }}>{w.label}</Text>
                                    </Pressable>
                                ))}
                            </ScrollView>
                        </View>

                        <View style={{ borderWidth: 1, borderColor: '#e5e7eb', borderRadius: 12, overflow: 'hidden' }}>
                            {/* Pricing Analysis Table - Main Products */}
                            <ScrollView
                                ref={mainScrollRef}
                                horizontal
                                bounces={false}
                                style={{ flex: 1 }}
                                contentContainerStyle={{ paddingBottom: 12 }}
                                onScroll={handleMainScroll}
                                scrollEventThrottle={16}
                                onScrollBeginDrag={() => { userScrollOwner.current = 'main'; }}
                                onScrollEndDrag={() => { setTimeout(() => { userScrollOwner.current = null; }, 100); }}
                                onMomentumScrollBegin={() => { userScrollOwner.current = 'main'; }}
                                onMomentumScrollEnd={() => { userScrollOwner.current = null; }}
                            >
                                <View style={styles.sheetContainer}>
                                    <View style={{ backgroundColor: '#f0f9ff', padding: 8 }}>
                                        <Text style={{ fontWeight: 'bold', color: '#0369a1', marginBottom: 8 }}>
                                            Main Products - {isApplyAll ? 'Apply All Workers' : (workers.find(w => w.id === selectedWorker)?.label || 'Select Worker')}
                                        </Text>
                                    </View>
                                    <GridHeader columns={[
                                        { key: 'sr', title: 'SR NO', width: 50, align: 'right' as const },
                                        { key: 'sku', title: 'SKU', width: 120 },
                                        { key: 'mrp', title: 'MRP', width: 60, align: 'right' as const },
                                        { key: 'retail', title: 'RETAIL RATE', width: 80, align: 'right' as const },
                                        { key: 'db', title: 'DB RATE', width: 70, align: 'right' as const },
                                        { key: 'aw', title: 'AW RATE', width: 70, align: 'right' as const },
                                        { key: 'diff1', title: 'SHOP COM', width: 70, align: 'right' as const, color: '#dc2626', fontWeight: 'bold' as const, backgroundColor: '#fef2f2' },
                                        { key: 'diff2', title: 'DB COM', width: 70, align: 'right' as const, color: '#dc2626', fontWeight: 'bold' as const, backgroundColor: '#fef2f2' },
                                        { key: 'diff3', title: 'SELF', width: 70, align: 'right' as const, color: '#dc2626', fontWeight: 'bold' as const, backgroundColor: '#fef2f2' }
                                    ]} />
                                    <View style={{ flex: 1 }}>
                                        <ScrollView style={{ flex: 1 }} keyboardShouldPersistTaps="handled">
                                            {mainOrderedNames.map((skuName, idx) => {
                                                const mrp = isApplyAll
                                                    ? (mrpData[-1]?.[skuName] || 0)
                                                    : ((selectedWorker && mrpData[selectedWorker]) ? mrpData[selectedWorker][skuName] || 0 : 0);
                                                const retail = rates[skuName] || 0;
                                                const jali = mainTableData[skuName]?.jali || 0;
                                                const opening = mainTableData[skuName]?.previous_qua || 0;
                                                const db = isApplyAll
                                                    ? (dbData[-1]?.[skuName] || 0)
                                                    : ((selectedWorker && dbData[selectedWorker]) ? dbData[selectedWorker][skuName] || 0 : 0);
                                                const aw = isApplyAll
                                                    ? (awData[-1]?.[skuName] || 0)
                                                    : ((selectedWorker && awData[selectedWorker]) ? awData[selectedWorker][skuName] || 0 : 0);
                                                const diff1 = Number((mrp - retail).toFixed(2));
                                                const diff2 = Number((retail - db).toFixed(2));
                                                const diff3 = Number((db - aw).toFixed(2));

                                                return (
                                                    <GridRow
                                                        key={skuName + idx}
                                                        columns={[
                                                            { key: 'sr', title: 'SR NO', width: 50, align: 'right' as const, editable: false },
                                                            { key: 'sku', title: 'SKU', width: 120, editable: false },
                                                            { key: 'mrp', title: 'MRP', width: 60, align: 'right' as const },
                                                            { key: 'retail', title: 'RETAIL RATE', width: 80, align: 'right' as const },
                                                            { key: 'db', title: 'DB RATE', width: 70, align: 'right' as const },
                                                            { key: 'aw', title: 'AW RATE', width: 70, align: 'right' as const },
                                                            { key: 'diff1', title: 'DIFF1', width: 70, align: 'right' as const, editable: false, color: '#dc2626', fontWeight: 'bold' as const, backgroundColor: '#fef2f2' },
                                                            { key: 'diff2', title: 'DIFF2', width: 70, align: 'right' as const, editable: false, color: '#dc2626', fontWeight: 'bold' as const, backgroundColor: '#fef2f2' },
                                                            { key: 'diff3', title: 'DIFF3', width: 70, align: 'right' as const, editable: false, color: '#dc2626', fontWeight: 'bold' as const, backgroundColor: '#fef2f2' }
                                                        ]}
                                                        row={{
                                                            sr: idx + 1,
                                                            sku: skuName,
                                                            mrp: mrp,
                                                            retail: retail,
                                                            db: db,
                                                            aw: aw,
                                                            diff1: diff1,
                                                            diff2: diff2,
                                                            diff3: diff3
                                                        } as any}
                                                        rowIndex={idx}
                                                        onChange={(k, v) => {
                                                            // Handle rate changes for retail rate (works for both Apply All and individual worker)
                                                            if (k === 'retail') {
                                                                const numValue = v === '' ? 0 : (Number(v) || 0);
                                                                setRates((r) => {
                                                                    const newRates = { ...r, [skuName]: numValue };
                                                                    return newRates;
                                                                });
                                                                if (isApplyAll) {
                                                                    setApplyAllRates(prev => ({ ...prev, [skuName]: numValue }));
                                                                }
                                                            }
                                                            // Handle Jali
                                                            if (k === 'jali') {
                                                                setMainTableData(prev => ({
                                                                    ...prev,
                                                                    [skuName]: {
                                                                        ...prev[skuName],
                                                                        sku_name: skuName,
                                                                        jali: Number(v) || 0
                                                                    }
                                                                }));
                                                            }
                                                            // Handle Opening
                                                            if (k === 'opening') {
                                                                setMainTableData(prev => ({
                                                                    ...prev,
                                                                    [skuName]: {
                                                                        ...prev[skuName],
                                                                        sku_name: skuName,
                                                                        previous_qua: Number(v) || 0
                                                                    }
                                                                }));
                                                            }
                                                            // Handle MRP changes - worker specific
                                                            // Handle MRP changes - worker specific or Apply All
                                                            if (k === 'mrp') {
                                                                if (isApplyAll) {
                                                                    setMrpData((m) => ({
                                                                        ...m,
                                                                        [-1]: { ...m[-1], [skuName]: Number(v) || 0 }
                                                                    }));
                                                                } else if (selectedWorker) {
                                                                    setMrpData((m) => ({
                                                                        ...m,
                                                                        [selectedWorker]: {
                                                                            ...m[selectedWorker],
                                                                            [skuName]: Number(v) || 0
                                                                        }
                                                                    }));
                                                                }
                                                            }
                                                            // Handle DB RATE changes - worker specific or Apply All
                                                            if (k === 'db') {
                                                                if (isApplyAll) {
                                                                    setDbData((d) => ({
                                                                        ...d,
                                                                        [-1]: {
                                                                            ...d[-1],
                                                                            [skuName]: Number(v) || 0
                                                                        }
                                                                    }));
                                                                } else if (selectedWorker) {
                                                                    setDbData((d) => ({
                                                                        ...d,
                                                                        [selectedWorker]: {
                                                                            ...d[selectedWorker],
                                                                            [skuName]: Number(v) || 0
                                                                        }
                                                                    }));
                                                                }
                                                            }
                                                            // Handle AW RATE changes - worker specific
                                                            // Handle AW RATE changes - worker specific or Apply All
                                                            if (k === 'aw') {
                                                                if (isApplyAll) {
                                                                    setAwData((a) => ({
                                                                        ...a,
                                                                        [-1]: { ...a[-1], [skuName]: Number(v) || 0 }
                                                                    }));
                                                                } else if (selectedWorker) {
                                                                    setAwData((a) => ({
                                                                        ...a,
                                                                        [selectedWorker]: {
                                                                            ...a[selectedWorker],
                                                                            [skuName]: Number(v) || 0
                                                                        }
                                                                    }));
                                                                }
                                                            }
                                                        }}
                                                        onEnterPress={(columnIndex) => {
                                                            // Excel-like navigation: move to next row when Enter is pressed
                                                            const nextIdx = idx + 1;
                                                            if (nextIdx < mainOrderedNames.length) {
                                                                // Focus the same column in the next row
                                                                const nextRowKey = `${nextIdx}-${columnIndex}`;
                                                                setTimeout(() => {
                                                                    if (gridRefs.current[nextRowKey]) {
                                                                        gridRefs.current[nextRowKey].focus();
                                                                    }
                                                                }, 100);
                                                            }
                                                        }}
                                                    />
                                                );
                                            })}
                                        </ScrollView>
                                    </View>
                                </View>
                            </ScrollView>

                            {/* Pricing Analysis Table - Extra Products */}
                            {extraOrderedNames.length > 0 && (
                                <ScrollView
                                    ref={extraScrollRef}
                                    horizontal
                                    bounces={false}
                                    style={{ flex: 1 }}
                                    contentContainerStyle={{ paddingBottom: 12 }}
                                    onScroll={handleExtraScroll}
                                    scrollEventThrottle={16}
                                    onScrollBeginDrag={() => { userScrollOwner.current = 'extra'; }}
                                    onScrollEndDrag={() => { setTimeout(() => { userScrollOwner.current = null; }, 100); }}
                                    onMomentumScrollBegin={() => { userScrollOwner.current = 'extra'; }}
                                    onMomentumScrollEnd={() => { userScrollOwner.current = null; }}
                                >
                                    <View style={styles.sheetContainer}>
                                        <View style={{ backgroundColor: '#fef3c7', padding: 8 }}>
                                            <Text style={{ fontWeight: 'bold', color: '#92400e' }}>
                                                Extra Products - {isApplyAll ? 'Apply All Workers' : (workers.find(w => w.id === selectedWorker)?.label || 'Select Worker')}
                                            </Text>
                                        </View>
                                        <GridHeader columns={[
                                            { key: 'sr', title: 'SR NO', width: 50, align: 'right' as const },
                                            { key: 'sku', title: 'SKU', width: 120 },
                                            { key: 'mrp', title: 'MRP', width: 60, align: 'right' as const },
                                            { key: 'retail', title: 'RETAIL RATE', width: 80, align: 'right' as const },
                                            { key: 'db', title: 'DB RATE', width: 70, align: 'right' as const },
                                            { key: 'aw', title: 'AW RATE', width: 70, align: 'right' as const },
                                            { key: 'diff1', title: 'SHOP COM', width: 70, align: 'right' as const, color: '#dc2626', fontWeight: 'bold' as const, backgroundColor: '#fef2f2' },
                                            { key: 'diff2', title: 'DB COM', width: 70, align: 'right' as const, color: '#dc2626', fontWeight: 'bold' as const, backgroundColor: '#fef2f2' },
                                            { key: 'diff3', title: 'SELF', width: 70, align: 'right' as const, color: '#dc2626', fontWeight: 'bold' as const, backgroundColor: '#fef2f2' }
                                        ]} />
                                        <View style={{ flex: 1 }}>
                                            <ScrollView style={{ flex: 1 }} keyboardShouldPersistTaps="handled">
                                                {extraOrderedNames.map((skuName, idx) => {
                                                    const mrp = isApplyAll
                                                        ? (mrpData[-1]?.[skuName] || 0)
                                                        : ((selectedWorker && mrpData[selectedWorker]) ? mrpData[selectedWorker][skuName] || 0 : 0);
                                                    const retail = rates[skuName] || 0;
                                                    const db = isApplyAll
                                                        ? (dbData[-1]?.[skuName] || 0)
                                                        : ((selectedWorker && dbData[selectedWorker]) ? dbData[selectedWorker][skuName] || 0 : 0);
                                                    const aw = isApplyAll
                                                        ? (awData[-1]?.[skuName] || 0)
                                                        : ((selectedWorker && awData[selectedWorker]) ? awData[selectedWorker][skuName] || 0 : 0);
                                                    const diff1 = Number((mrp - retail).toFixed(2));
                                                    const diff2 = Number((retail - db).toFixed(2));
                                                    const diff3 = Number((db - aw).toFixed(2));

                                                    return (
                                                        <GridRow
                                                            key={skuName + idx}
                                                            columns={[
                                                                { key: 'sr', title: 'SR NO', width: 50, align: 'right' as const, editable: false },
                                                                { key: 'sku', title: 'SKU', width: 120, editable: false },
                                                                { key: 'mrp', title: 'MRP', width: 60, align: 'right' as const },
                                                                { key: 'retail', title: 'RETAIL RATE', width: 80, align: 'right' as const },
                                                                { key: 'db', title: 'DB RATE', width: 70, align: 'right' as const },
                                                                { key: 'aw', title: 'AW RATE', width: 70, align: 'right' as const },
                                                                { key: 'diff1', title: 'DIFF1', width: 70, align: 'right' as const, editable: false, color: '#dc2626', fontWeight: 'bold' as const, backgroundColor: '#fef2f2' },
                                                                { key: 'diff2', title: 'DIFF2', width: 70, align: 'right' as const, editable: false, color: '#dc2626', fontWeight: 'bold' as const, backgroundColor: '#fef2f2' },
                                                                { key: 'diff3', title: 'DIFF3', width: 70, align: 'right' as const, editable: false, color: '#dc2626', fontWeight: 'bold' as const, backgroundColor: '#fef2f2' }
                                                            ]}
                                                            row={{
                                                                sr: idx + 1,
                                                                sku: skuName,
                                                                mrp: mrp,
                                                                retail: retail,
                                                                db: db,
                                                                aw: aw,
                                                                diff1: diff1,
                                                                diff2: diff2,
                                                                diff3: diff3
                                                            } as any}
                                                            rowIndex={idx}
                                                            onChange={(k, v) => {
                                                                // Handle rate changes for retail rate (works for both Apply All and individual worker)
                                                                if (k === 'retail') {
                                                                    const numValue = v === '' ? 0 : (Number(v) || 0);
                                                                    setRates((r) => ({ ...r, [skuName]: numValue }));
                                                                    if (isApplyAll) {
                                                                        setApplyAllRates(prev => ({ ...prev, [skuName]: numValue }));
                                                                    }
                                                                }
                                                                // Handle MRP changes - worker specific or Apply All
                                                                if (k === 'mrp') {
                                                                    if (isApplyAll) {
                                                                        setMrpData((m) => ({
                                                                            ...m,
                                                                            [-1]: { ...m[-1], [skuName]: Number(v) || 0 }
                                                                        }));
                                                                    } else if (selectedWorker) {
                                                                        setMrpData((m) => ({
                                                                            ...m,
                                                                            [selectedWorker]: {
                                                                                ...m[selectedWorker],
                                                                                [skuName]: Number(v) || 0
                                                                            }
                                                                        }));
                                                                    }
                                                                }
                                                                // Handle DB RATE changes - worker specific or Apply All
                                                                if (k === 'db') {
                                                                    if (isApplyAll) {
                                                                        setDbData((d) => ({
                                                                            ...d,
                                                                            [-1]: {
                                                                                ...d[-1],
                                                                                [skuName]: Number(v) || 0
                                                                            }
                                                                        }));
                                                                    } else if (selectedWorker) {
                                                                        setDbData((d) => ({
                                                                            ...d,
                                                                            [selectedWorker]: {
                                                                                ...d[selectedWorker],
                                                                                [skuName]: Number(v) || 0
                                                                            }
                                                                        }));
                                                                    }
                                                                }
                                                                // Handle AW RATE changes - worker specific or Apply All
                                                                if (k === 'aw') {
                                                                    if (isApplyAll) {
                                                                        setAwData((a) => ({
                                                                            ...a,
                                                                            [-1]: { ...a[-1], [skuName]: Number(v) || 0 }
                                                                        }));
                                                                    } else if (selectedWorker) {
                                                                        setAwData((a) => ({
                                                                            ...a,
                                                                            [selectedWorker]: {
                                                                                ...a[selectedWorker],
                                                                                [skuName]: Number(v) || 0
                                                                            }
                                                                        }));
                                                                    }
                                                                }
                                                            }}
                                                            onEnterPress={(columnIndex) => {
                                                                // Excel-like navigation: move to next row when Enter is pressed
                                                                const nextIdx = idx + 1;
                                                                if (nextIdx < extraOrderedNames.length) {
                                                                    // Focus the same column in the next row
                                                                    const nextRowKey = `${nextIdx}-${columnIndex}`;
                                                                    setTimeout(() => {
                                                                        if (gridRefs.current[nextRowKey]) {
                                                                            gridRefs.current[nextRowKey].focus();
                                                                        }
                                                                    }, 100);
                                                                }
                                                            }}
                                                        />
                                                    );
                                                })}
                                            </ScrollView>
                                        </View>
                                    </View>
                                </ScrollView>
                            )}
                        </View>
                    </ScrollView>
                )}
            </KeyboardAvoidingView>
        </SafeAreaView>
    );
}

export function ReportingTab() {

    const [location, setLocation] = useState<string | null>(null);
    const [startDate, setStartDate] = useState<Date>(new Date());
    const [endDate, setEndDate] = useState<Date>(new Date());

    // UI States
    const [showStartPicker, setShowStartPicker] = useState<boolean>(false);
    const [showEndPicker, setShowEndPicker] = useState<boolean>(false);
    const [showLocationDropdown, setShowLocationDropdown] = useState(false);
    const [workers, setWorkers] = useState<Array<{ id: number; username: string; label?: string }>>([]);

    // Data State
    const [reportRows, setReportRows] = useState<any[]>([]);
    const [loading, setLoading] = useState(false);

    useEffect(() => {
        (async () => {
            const w = await getWorkerDetails();
            setWorkers(w.map(worker => ({ ...worker, label: worker.location || worker.username })));
        })();
    }, []);

    async function generateView() {
        setLoading(true);
        try {
            const start = startDate.toISOString().slice(0, 10);
            const end = endDate.toISOString().slice(0, 10);

            // Fetch submissions
            const submissions = await fetchSubmissionsInRange(start, end);

            // Filter by location
            const filteredSubmissions = location
                ? submissions.filter(s => s.worker === location || s.worker_id === Number(location))
                : submissions;

            if (filteredSubmissions.length === 0) {
                setReportRows([]);
                Alert.alert('No Data', 'No submissions found for this period/location.');
                setLoading(false);
                return;
            }

            // Consolidate Data
            const pivot: Record<string, any> = {};
            // Initialize with default SKUs to ensure full list
            for (const name of DEFAULT_SKUS) {
                pivot[name] = { name, sku: 0, mr: 0, fr: 0, delb_rate: 0, sale: 0, amount: 0, ordering: 0 };
            }

            for (const s of filteredSubmissions) {
                const lines = await fetchLinesForSubmission(s.id);
                for (const l of lines) {
                    if (!pivot[l.name]) {
                        pivot[l.name] = { name: l.name, sku: 0, mr: 0, fr: 0, delb_rate: 0, sale: 0, amount: 0, ordering: 0 };
                    }
                    // Sum up values
                    pivot[l.name].sku += (Number(l.sku) || 0);
                    pivot[l.name].mr += (Number(l.mr) || 0);
                    pivot[l.name].fr += (Number(l.fr) || 0);
                    pivot[l.name].sale += (Number(l.sale) || 0);
                    pivot[l.name].amount += (Number(l.amount) || 0);
                    pivot[l.name].ordering += (Number(l.ordering) || 0);

                    // Rate is tricky for ranges. We'll use the latest or just 0. 
                    // Detailed table has 'delb_rate'. If it varies, summing is wrong. 
                    // Let's use the rate from the last record or just keep it 0 to indicate "N/A" for range.
                    // Or average? Cost * Qty? 
                    // Total Amount is correct sum. Total Sale is correct sum.
                    // Implied Rate = Total Amount / Total Sale (if sale > 0).
                    // Let's try to calculate implied rate for display
                }
            }

            // Post-process implied rate
            Object.values(pivot).forEach(row => {
                if (row.sale > 0) {
                    row.delb_rate = Number((row.amount / row.sale).toFixed(2));
                }
            });

            setReportRows(Object.values(pivot));

        } catch (e: any) {
            console.error(e);
            Alert.alert('Error', 'Failed to generate report');
        } finally {
            setLoading(false);
        }
    }

    const selectedWorkerLabel = workers.find(w => w.username === location)?.label || location || 'Select Location';

    return (
        <SafeAreaView style={{ flex: 1, backgroundColor: '#fff' }}>
            <View style={{ padding: 16, backgroundColor: '#fff', borderBottomWidth: 1, borderColor: '#e2e8f0' }}>
                <Text style={{ fontSize: 20, fontWeight: 'bold', marginBottom: 16, color: '#1e293b' }}>Consolidated Report</Text>

                {/* Controls Container */}
                <View style={{ gap: 12 }}>
                    {/* Location */}
                    <View style={{ zIndex: 1000 }}>
                        <Pressable
                            onPress={() => setShowLocationDropdown(!showLocationDropdown)}
                            style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 12, borderWidth: 1, borderColor: '#cbd5e1', borderRadius: 8, backgroundColor: '#f8fafc' }}
                        >
                            <Text style={{ color: location ? '#0f172a' : '#64748b' }}>{selectedWorkerLabel}</Text>
                            <Feather name="chevron-down" size={18} color="#64748b" />
                        </Pressable>
                        {showLocationDropdown && (
                            <View style={{ position: 'absolute', top: '100%', left: 0, right: 0, borderWidth: 1, borderColor: '#e2e8f0', borderRadius: 8, marginTop: 4, backgroundColor: 'white', elevation: 5, shadowColor: '#000', shadowOpacity: 0.1, shadowRadius: 4 }}>
                                <Pressable onPress={() => { setLocation(null); setShowLocationDropdown(false); }} style={{ padding: 12, borderBottomWidth: 1, borderColor: '#f1f5f9' }}>
                                    <Text style={{ color: !location ? '#0ea5e9' : '#334155' }}>All Locations</Text>
                                </Pressable>
                                {workers.map(w => (
                                    <Pressable key={w.id} onPress={() => { setLocation(w.username); setShowLocationDropdown(false); }} style={{ padding: 12, borderBottomWidth: 1, borderColor: '#f1f5f9' }}>
                                        <Text style={{ color: location === w.username ? '#0ea5e9' : '#334155' }}>{w.label}</Text>
                                    </Pressable>
                                ))}
                            </View>
                        )}
                    </View>

                    {/* Dates */}
                    <View style={{ flexDirection: 'row', gap: 12 }}>
                        <Pressable onPress={() => setShowStartPicker(true)} style={{ flex: 1, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 12, borderWidth: 1, borderColor: '#cbd5e1', borderRadius: 8, backgroundColor: '#f8fafc' }}>
                            <View>
                                <Text style={{ fontSize: 10, color: '#64748b' }}>START</Text>
                                <Text style={{ color: '#0f172a' }}>{startDate.toLocaleDateString()}</Text>
                            </View>
                            <Feather name="calendar" size={16} color="#64748b" />
                        </Pressable>
                        <Pressable onPress={() => setShowEndPicker(true)} style={{ flex: 1, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 12, borderWidth: 1, borderColor: '#cbd5e1', borderRadius: 8, backgroundColor: '#f8fafc' }}>
                            <View>
                                <Text style={{ fontSize: 10, color: '#64748b' }}>END</Text>
                                <Text style={{ color: '#0f172a' }}>{endDate.toLocaleDateString()}</Text>
                            </View>
                            <Feather name="calendar" size={16} color="#64748b" />
                        </Pressable>
                    </View>

                    {/* Action */}
                    <Pressable
                        onPress={generateView}
                        disabled={loading}
                        style={{ backgroundColor: '#0ea5e9', padding: 14, borderRadius: 8, alignItems: 'center' }}
                    >
                        {loading ? <ActivityIndicator color="white" /> : <Text style={{ color: 'white', fontWeight: 'bold' }}>View Report</Text>}
                    </Pressable>
                </View>
            </View>

            {/* Pickers */}
            {showStartPicker && (
                <DateTimePicker value={startDate} mode="date" onChange={(e: any, d?: Date) => { setShowStartPicker(false); if (d) setStartDate(d); }} />
            )}
            {showEndPicker && (
                <DateTimePicker value={endDate} mode="date" onChange={(e: any, d?: Date) => { setShowEndPicker(false); if (d) setEndDate(d); }} />
            )}

            {/* Table Area */}
            <View style={{ flex: 1, paddingHorizontal: 16, paddingTop: 16 }}>
                <View style={{ backgroundColor: '#fff', borderWidth: 1, borderColor: '#d1d5db', borderRadius: 12, overflow: 'hidden', flex: 1 }}>
                    <ScrollView horizontal bounces={false}>
                        <View style={{ minWidth: 1000 }}>
                            <GridHeader columns={[
                                { key: 'name', title: 'SKU', width: 80 },
                                { key: 'sku', title: 'SKU', width: 50, align: 'right' as const },
                                { key: 'mr', title: 'MR', width: 50, align: 'right' as const },
                                { key: 'fr', title: 'FR', width: 50, align: 'right' as const },
                                { key: 'delb_rate', title: 'RATE', width: 60, align: 'right' as const },
                                { key: 'sale', title: 'SALE', width: 50, align: 'right' as const },
                                { key: 'amount', title: 'AMT', width: 60, align: 'right' as const },
                                { key: 'ordering', title: 'ORD', width: 50, align: 'right' as const },
                            ]} />
                            <ScrollView style={{ height: '100%' }}>
                                {reportRows.map((r, idx) => (
                                    <GridRow key={r.name + idx} columns={[
                                        { key: 'name', title: 'SKU', width: 80, editable: false },
                                        { key: 'sku', title: 'SKU', width: 50, align: 'right' as const, editable: false },
                                        { key: 'mr', title: 'MR', width: 50, align: 'right' as const, editable: false },
                                        { key: 'fr', title: 'FR', width: 50, align: 'right' as const, editable: false },
                                        { key: 'delb_rate', title: 'RATE', width: 60, align: 'right' as const, editable: false },
                                        { key: 'sale', title: 'SALE', width: 50, align: 'right' as const, editable: false },
                                        { key: 'amount', title: 'AMT', width: 60, align: 'right' as const, editable: false },
                                        { key: 'ordering', title: 'ORD', width: 50, align: 'right' as const, editable: false },
                                    ]} row={r} rowIndex={idx} onChange={() => { }} />
                                ))}
                            </ScrollView>
                        </View>
                    </ScrollView>

                    {/* Fixed Footer for Grand Totals */}
                    {reportRows.length > 0 && (
                        <View style={{ padding: 12, borderTopWidth: 1, borderColor: '#cbd5e1', backgroundColor: '#f8fafc' }}>
                            <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 4 }}>
                                <Text style={{ fontSize: 16, fontWeight: 'bold' }}>Total Sales</Text>
                                <Text style={{ fontSize: 16, fontWeight: 'bold', color: '#059669' }}>
                                    {reportRows.reduce((s, r) => s + (Number(r.sale) || 0), 0)}
                                </Text>
                            </View>
                            <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                                <Text style={{ fontSize: 16, fontWeight: 'bold' }}>Total Amount</Text>
                                <Text style={{ fontSize: 16, fontWeight: 'bold', color: '#2563eb' }}>
                                    ₹{reportRows.reduce((s, r) => s + (Number(r.amount) || 0), 0).toFixed(2)}
                                </Text>
                            </View>
                        </View>
                    )}
                </View>
            </View>
        </SafeAreaView>
    );
}

export function TotalsTab() {

    const [date, setDate] = useState<Date | null>(null);
    const [showPicker, setShowPicker] = useState<boolean>(false);
    const [rows, setRows] = useState<any[]>([]);
    const [selectedRowIndex, setSelectedRowIndex] = useState<number | null>(null);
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

    const handleRowSelect = (rowIndex: number) => {
        setSelectedRowIndex(selectedRowIndex === rowIndex ? null : rowIndex);
    };

    async function refresh(d: Date | null = date) {
        const day = d ? d.toISOString().slice(0, 10) : null;
        const totals = await fetchApprovedTotalsBySku(day);
        // order by global seq if available
        const seq = await getSkuSequence();
        const order = seq?.map((s: any) => s.name) ?? DEFAULT_SKUS;
        const map: Record<string, any> = {}; totals.forEach(t => map[t.name] = t);
        setRows(order.map((n) => ({ name: n, ...(map[n] ?? { t_sku: 0, t_mr: 0, t_fr: 0, t_sale: 0, amount: 0 }) })));
    }
    useEffect(() => { void refresh(null); }, []);
    useEffect(() => { void refresh(date); }, [date]);

    // Split rows into main and extra sections
    const mPizzaIndex = DEFAULT_SKUS.findIndex(name => name === 'M PIZZA 150');
    const mainSkuNames = mPizzaIndex >= 0 ? DEFAULT_SKUS.slice(0, mPizzaIndex + 1) : DEFAULT_SKUS;
    const extraSkuNames = mPizzaIndex >= 0 ? DEFAULT_SKUS.slice(mPizzaIndex + 1) : [];
    const mainRows = rows.filter((r) => mainSkuNames.includes(r.name));
    const extraRows = rows.filter((r) => extraSkuNames.includes(r.name));

    const totalAmount = rows.reduce((s, r) => s + (Number(r.amount) || 0), 0);
    return (
        <SafeAreaView style={{ flex: 1, backgroundColor: '#fff' }}>
            <View style={{ padding: 12, borderBottomWidth: 1, borderColor: '#eee', flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                <Text style={{ fontSize: 16, fontWeight: '600' }}>Total (Approved)</Text>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                    <Pressable onPress={() => setShowPicker(true)} style={{ paddingHorizontal: 12, paddingVertical: 8, borderWidth: 1, borderColor: '#cbd5e1', borderRadius: 999 }}>
                        <Text>{date ? date.toLocaleDateString() : 'All dates'}</Text>
                    </Pressable>
                    {showPicker ? (
                        <DateTimePicker value={date ?? new Date()} mode="date" onChange={(e: any, d?: Date) => { setShowPicker(false); if (d) setDate(d); }} />
                    ) : null}
                    <Pressable onPress={() => { setDate(null); void refresh(null); }} style={{ paddingHorizontal: 12, paddingVertical: 8 }}>
                        <Text>Clear</Text>
                    </Pressable>
                </View>
            </View>
            <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingHorizontal: 12 }}>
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
                    <View style={styles.sheetContainer}>
                        <GridHeader columns={[
                            { key: 'name', title: 'SKU', width: 100 },
                            { key: 't_sku', title: 'T.SKU', width: 60, align: 'right' as const },
                            { key: 't_mr', title: 'T.MR', width: 60, align: 'right' as const, color: '#dc2626', fontWeight: 'bold' as const, backgroundColor: '#fef2f2' },
                            { key: 't_fr', title: 'T.FR', width: 60, align: 'right' as const, color: '#dc2626', fontWeight: 'bold' as const, backgroundColor: '#fef2f2' },
                            { key: 't_sale', title: 'T.SALE', width: 70, align: 'right' as const, color: '#059669', fontWeight: 'bold' as const, backgroundColor: '#f0fdf4' },
                            { key: 't_mr_value', title: 'T.MR VALUE', width: 80, align: 'right' as const, color: '#dc2626', fontWeight: 'bold' as const, backgroundColor: '#fef2f2' },
                            { key: 't_fr_value', title: 'T.FR VALUE', width: 80, align: 'right' as const, color: '#dc2626', fontWeight: 'bold' as const, backgroundColor: '#fef2f2' },
                            { key: 't_amount', title: 'T.AMT', width: 80, align: 'right' as const, color: '#059669', fontWeight: 'bold' as const, backgroundColor: '#f0fdf4' },
                            { key: 't_db_comm', title: 'T.DB COMM', width: 80, align: 'right' as const, color: '#dc2626', fontWeight: 'bold' as const, backgroundColor: '#fef2f2' },
                            { key: 'percentage', title: '%', width: 70, align: 'right' as const, color: '#059669', fontWeight: 'bold' as const, backgroundColor: '#f0fdf4' },
                            { key: 'remark', title: 'REMARK', width: 80, align: 'right' as const, color: '#dc2626', fontWeight: 'bold' as const, backgroundColor: '#fef2f2' }
                        ]} />
                        <View style={{ flex: 1 }}>
                            <ScrollView style={{ flex: 1 }}>
                                {mainRows.map((r, idx) => {
                                    // Calculate all values
                                    const tSku = Number(r.t_sku) || 0;
                                    const tMr = Number(r.t_mr) || 0;
                                    const tFr = Number(r.t_fr) || 0;
                                    const tSale = Number(r.t_sale) || 0;
                                    const delbRate = Number(r.delb_rate) || 0;

                                    // Calculate T.MR VALUE = T.MR * DEL.B RATE
                                    const tMrValue = tMr * delbRate;

                                    // Calculate T.FR VALUE = T.FR * DEL.B RATE
                                    const tFrValue = tFr * delbRate;

                                    // Calculate T.AMT = T.MR VALUE + T.FR VALUE
                                    const tAmount = tMrValue + tFrValue;

                                    // Calculate T.SALE VALUE = T.SALE * DEL.B RATE
                                    const tSaleValue = tSale * delbRate;

                                    // Calculate percentage = (T.MR * 100) / T.SKU
                                    const percentage = tSku > 0 ? (tMr * 100) / tSku : 0;

                                    // Calculate D.B Commission (sum of all D.B commission for this SKU)
                                    const tDbComm = Number(r.db_comm) || 0;

                                    // Calculate remark: T.SKU - (T.MR + T.FR)
                                    const remark = tSku - (tMr + tFr);

                                    return (
                                        <GridRow
                                            key={r.name + idx}
                                            columns={[
                                                { key: 'name', title: 'SKU', width: 100, editable: false },
                                                { key: 't_sku', title: 'T.SKU', width: 60, align: 'right' as const, editable: false },
                                                { key: 't_mr', title: 'T.MR', width: 60, align: 'right' as const, editable: false, color: '#dc2626', fontWeight: 'bold' as const, backgroundColor: '#fef2f2' },
                                                { key: 't_fr', title: 'T.FR', width: 60, align: 'right' as const, editable: false, color: '#dc2626', fontWeight: 'bold' as const, backgroundColor: '#fef2f2' },
                                                { key: 't_sale', title: 'T.SALE', width: 70, align: 'right' as const, editable: false, color: '#059669', fontWeight: 'bold' as const, backgroundColor: '#f0fdf4' },
                                                { key: 't_mr_value', title: 'T.MR VALUE', width: 80, align: 'right' as const, editable: false, color: '#dc2626', fontWeight: 'bold' as const, backgroundColor: '#fef2f2' },
                                                { key: 't_fr_value', title: 'T.FR VALUE', width: 80, align: 'right' as const, editable: false, color: '#dc2626', fontWeight: 'bold' as const, backgroundColor: '#fef2f2' },
                                                { key: 't_amount', title: 'T.AMT', width: 80, align: 'right' as const, editable: false, color: '#059669', fontWeight: 'bold' as const, backgroundColor: '#f0fdf4' },
                                                { key: 't_db_comm', title: 'T.DB COMM', width: 80, align: 'right' as const, editable: false, color: '#dc2626', fontWeight: 'bold' as const, backgroundColor: '#fef2f2' },
                                                { key: 'percentage', title: '%', width: 70, align: 'right' as const, editable: false, color: '#059669', fontWeight: 'bold' as const, backgroundColor: '#f0fdf4' },
                                                { key: 'remark', title: 'REMARK', width: 80, align: 'right' as const, editable: false, color: '#dc2626', fontWeight: 'bold' as const, backgroundColor: '#fef2f2' }
                                            ]}
                                            row={{ ...r, t_sale: tSku - (tMr + tFr), t_mr_value: tMrValue, t_fr_value: tFrValue, t_amount: tAmount, t_db_comm: tDbComm, percentage, remark }}
                                            onChange={() => { }}
                                            onRowPress={() => handleRowSelect(idx)}
                                            rowIndex={idx}
                                            isSelected={selectedRowIndex === idx}
                                        />
                                    );
                                })}
                            </ScrollView>
                        </View>
                        <View style={styles.footerRow}>
                            <Text style={[styles.footerCell, { width: 100, fontWeight: '600' }]}>Totals</Text>
                            <Text style={[styles.footerCell, { width: 60, textAlign: 'right', fontWeight: '600' }]}>{mainRows.reduce((s, r) => s + (Number(r.t_sku) || 0), 0)}</Text>
                            <Text style={[styles.footerCell, { width: 60, textAlign: 'right', fontWeight: '600', color: '#dc2626' }]}>{mainRows.reduce((s, r) => s + (Number(r.t_mr) || 0), 0)}</Text>
                            <Text style={[styles.footerCell, { width: 60, textAlign: 'right', fontWeight: '600', color: '#dc2626' }]}>{mainRows.reduce((s, r) => s + (Number(r.t_fr) || 0), 0)}</Text>
                            <Text style={[styles.footerCell, { width: 70, textAlign: 'right', fontWeight: '600', color: '#059669' }]}>
                                {mainRows.reduce((s, r) => {
                                    const tSku = Number(r.t_sku) || 0;
                                    const tMr = Number(r.t_mr) || 0;
                                    const tFr = Number(r.t_fr) || 0;
                                    return s + (tSku - (tMr + tFr));
                                }, 0)}
                            </Text>
                            <Text style={[styles.footerCell, { width: 80, textAlign: 'right', fontWeight: '600', color: '#dc2626' }]}>
                                {mainRows.reduce((s, r) => {
                                    const tMr = Number(r.t_mr) || 0;
                                    const delbRate = Number(r.delb_rate) || 0;
                                    return s + (tMr * delbRate);
                                }, 0).toFixed(2)}
                            </Text>
                            <Text style={[styles.footerCell, { width: 80, textAlign: 'right', fontWeight: '600', color: '#dc2626' }]}>
                                {mainRows.reduce((s, r) => {
                                    const tFr = Number(r.t_fr) || 0;
                                    const delbRate = Number(r.delb_rate) || 0;
                                    return s + (tFr * delbRate);
                                }, 0).toFixed(2)}
                            </Text>
                            <Text style={[styles.footerCell, { width: 80, textAlign: 'right', fontWeight: '600', color: '#059669' }]}>
                                {mainRows.reduce((s, r) => {
                                    const tMr = Number(r.t_mr) || 0;
                                    const tFr = Number(r.t_fr) || 0;
                                    const delbRate = Number(r.delb_rate) || 0;
                                    return s + ((tMr + tFr) * delbRate);
                                }, 0).toFixed(2)}
                            </Text>
                            <Text style={[styles.footerCell, { width: 80, textAlign: 'right', fontWeight: '600', color: '#dc2626' }]}>{mainRows.reduce((s, r) => s + (Number(r.db_comm) || 0), 0)}</Text>
                            <Text style={[styles.footerCell, { width: 70, textAlign: 'right', fontWeight: '600', color: '#059669' }]}>
                                {(() => {
                                    const totalTMr = mainRows.reduce((s, r) => s + (Number(r.t_mr) || 0), 0);
                                    const totalTSku = mainRows.reduce((s, r) => s + (Number(r.t_sku) || 0), 0);
                                    return totalTSku > 0 ? ((totalTMr * 100) / totalTSku).toFixed(1) : '0.0';
                                })()}%
                            </Text>
                            <Text style={[styles.footerCell, { width: 80, textAlign: 'right', fontWeight: '600', color: '#dc2626' }]}>
                                {mainRows.reduce((s, r) => {
                                    const tSku = Number(r.t_sku) || 0;
                                    const tMr = Number(r.t_mr) || 0;
                                    const tFr = Number(r.t_fr) || 0;
                                    return s + (tSku - (tMr + tFr));
                                }, 0)}
                            </Text>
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
                            <View style={styles.sheetContainer}>
                                <GridHeader columns={[
                                    { key: 'name', title: 'SKU', width: 100 },
                                    { key: 't_sku', title: 'T.SKU', width: 60, align: 'right' as const },
                                    { key: 't_mr', title: 'T.MR', width: 60, align: 'right' as const, color: '#dc2626', fontWeight: 'bold' as const, backgroundColor: '#fef2f2' },
                                    { key: 't_fr', title: 'T.FR', width: 60, align: 'right' as const, color: '#dc2626', fontWeight: 'bold' as const, backgroundColor: '#fef2f2' },
                                    { key: 't_sale', title: 'T.SALE', width: 70, align: 'right' as const, color: '#059669', fontWeight: 'bold' as const, backgroundColor: '#f0fdf4' },
                                    { key: 't_mr_value', title: 'T.MR VALUE', width: 80, align: 'right' as const, color: '#dc2626', fontWeight: 'bold' as const, backgroundColor: '#fef2f2' },
                                    { key: 't_fr_value', title: 'T.FR VALUE', width: 80, align: 'right' as const, color: '#dc2626', fontWeight: 'bold' as const, backgroundColor: '#fef2f2' },
                                    { key: 't_amount', title: 'T.AMT', width: 80, align: 'right' as const, color: '#059669', fontWeight: 'bold' as const, backgroundColor: '#f0fdf4' },
                                    { key: 't_db_comm', title: 'T.DB COMM', width: 80, align: 'right' as const, color: '#dc2626', fontWeight: 'bold' as const, backgroundColor: '#fef2f2' },
                                    { key: 'percentage', title: '%', width: 70, align: 'right' as const, color: '#059669', fontWeight: 'bold' as const, backgroundColor: '#f0fdf4' },
                                    { key: 'remark', title: 'REMARK', width: 80, align: 'right' as const, color: '#dc2626', fontWeight: 'bold' as const, backgroundColor: '#fef2f2' }
                                ]} />
                                <View style={{ flex: 1 }}>
                                    <ScrollView style={{ flex: 1 }}>
                                        {extraRows.map((r, idx) => {
                                            // Calculate all values
                                            const tSku = Number(r.t_sku) || 0;
                                            const tMr = Number(r.t_mr) || 0;
                                            const tFr = Number(r.t_fr) || 0;
                                            const tSale = Number(r.t_sale) || 0;
                                            const delbRate = Number(r.delb_rate) || 0;

                                            // Calculate T.MR VALUE = T.MR * DEL.B RATE
                                            const tMrValue = tMr * delbRate;

                                            // Calculate T.FR VALUE = T.FR * DEL.B RATE
                                            const tFrValue = tFr * delbRate;

                                            // Calculate T.AMT = T.MR VALUE + T.FR VALUE
                                            const tAmount = tMrValue + tFrValue;

                                            // Calculate T.SALE VALUE = T.SALE * DEL.B RATE
                                            const tSaleValue = tSale * delbRate;

                                            // Calculate percentage = (T.MR * 100) / T.SKU
                                            const percentage = tSku > 0 ? (tMr * 100) / tSku : 0;

                                            // Calculate D.B Commission (sum of all D.B commission for this SKU)
                                            const tDbComm = Number(r.db_comm) || 0;

                                            // Calculate remark: T.SKU - (T.MR + T.FR)
                                            const remark = tSku - (tMr + tFr);

                                            return (
                                                <GridRow
                                                    key={r.name + idx}
                                                    columns={[
                                                        { key: 'name', title: 'SKU', width: 100, editable: false },
                                                        { key: 't_sku', title: 'T.SKU', width: 60, align: 'right' as const, editable: false },
                                                        { key: 't_mr', title: 'T.MR', width: 60, align: 'right' as const, editable: false, color: '#dc2626', fontWeight: 'bold' as const, backgroundColor: '#fef2f2' },
                                                        { key: 't_fr', title: 'T.FR', width: 60, align: 'right' as const, editable: false, color: '#dc2626', fontWeight: 'bold' as const, backgroundColor: '#fef2f2' },
                                                        { key: 't_sale', title: 'T.SALE', width: 70, align: 'right' as const, editable: false, color: '#059669', fontWeight: 'bold' as const, backgroundColor: '#f0fdf4' },
                                                        { key: 't_mr_value', title: 'T.MR VALUE', width: 80, align: 'right' as const, editable: false, color: '#dc2626', fontWeight: 'bold' as const, backgroundColor: '#fef2f2' },
                                                        { key: 't_fr_value', title: 'T.FR VALUE', width: 80, align: 'right' as const, editable: false, color: '#dc2626', fontWeight: 'bold' as const, backgroundColor: '#fef2f2' },
                                                        { key: 't_amount', title: 'T.AMT', width: 80, align: 'right' as const, editable: false, color: '#059669', fontWeight: 'bold' as const, backgroundColor: '#f0fdf4' },
                                                        { key: 't_db_comm', title: 'T.DB COMM', width: 80, align: 'right' as const, editable: false, color: '#dc2626', fontWeight: 'bold' as const, backgroundColor: '#fef2f2' },
                                                        { key: 'percentage', title: '%', width: 70, align: 'right' as const, editable: false, color: '#059669', fontWeight: 'bold' as const, backgroundColor: '#f0fdf4' },
                                                        { key: 'remark', title: 'REMARK', width: 80, align: 'right' as const, editable: false, color: '#dc2626', fontWeight: 'bold' as const, backgroundColor: '#fef2f2' }
                                                    ]}
                                                    row={{ ...r, t_sale: tSku - (tMr + tFr), t_mr_value: tMrValue, t_fr_value: tFrValue, t_amount: tAmount, t_db_comm: tDbComm, percentage, remark }}
                                                    onChange={() => { }}
                                                    onRowPress={() => handleRowSelect(idx + mainRows.length)}
                                                    rowIndex={idx + mainRows.length}
                                                    isSelected={selectedRowIndex === (idx + mainRows.length)}
                                                />
                                            );
                                        })}
                                    </ScrollView>
                                </View>
                                <View style={styles.footerRow}>
                                    <Text style={[styles.footerCell, { width: 100, fontWeight: '600' }]}>Totals</Text>
                                    <Text style={[styles.footerCell, { width: 60, textAlign: 'right', fontWeight: '600' }]}>{extraRows.reduce((s, r) => s + (Number(r.t_sku) || 0), 0)}</Text>
                                    <Text style={[styles.footerCell, { width: 60, textAlign: 'right', fontWeight: '600', color: '#dc2626' }]}>{extraRows.reduce((s, r) => s + (Number(r.t_mr) || 0), 0)}</Text>
                                    <Text style={[styles.footerCell, { width: 60, textAlign: 'right', fontWeight: '600', color: '#dc2626' }]}>{extraRows.reduce((s, r) => s + (Number(r.t_fr) || 0), 0)}</Text>
                                    <Text style={[styles.footerCell, { width: 70, textAlign: 'right', fontWeight: '600', color: '#059669' }]}>
                                        {extraRows.reduce((s, r) => {
                                            const tSku = Number(r.t_sku) || 0;
                                            const tMr = Number(r.t_mr) || 0;
                                            const tFr = Number(r.t_fr) || 0;
                                            return s + (tSku - (tMr + tFr));
                                        }, 0)}
                                    </Text>
                                    <Text style={[styles.footerCell, { width: 80, textAlign: 'right', fontWeight: '600', color: '#dc2626' }]}>
                                        {extraRows.reduce((s, r) => {
                                            const tMr = Number(r.t_mr) || 0;
                                            const delbRate = Number(r.delb_rate) || 0;
                                            return s + (tMr * delbRate);
                                        }, 0).toFixed(2)}
                                    </Text>
                                    <Text style={[styles.footerCell, { width: 80, textAlign: 'right', fontWeight: '600', color: '#dc2626' }]}>
                                        {extraRows.reduce((s, r) => {
                                            const tFr = Number(r.t_fr) || 0;
                                            const delbRate = Number(r.delb_rate) || 0;
                                            return s + (tFr * delbRate);
                                        }, 0).toFixed(2)}
                                    </Text>
                                    <Text style={[styles.footerCell, { width: 80, textAlign: 'right', fontWeight: '600', color: '#059669' }]}>
                                        {extraRows.reduce((s, r) => {
                                            const tMr = Number(r.t_mr) || 0;
                                            const tFr = Number(r.t_fr) || 0;
                                            const delbRate = Number(r.delb_rate) || 0;
                                            return s + ((tMr + tFr) * delbRate);
                                        }, 0).toFixed(2)}
                                    </Text>
                                    <Text style={[styles.footerCell, { width: 80, textAlign: 'right', fontWeight: '600', color: '#dc2626' }]}>{extraRows.reduce((s, r) => s + (Number(r.db_comm) || 0), 0)}</Text>
                                    <Text style={[styles.footerCell, { width: 70, textAlign: 'right', fontWeight: '600', color: '#059669' }]}>
                                        {(() => {
                                            const totalTMr = extraRows.reduce((s, r) => s + (Number(r.t_mr) || 0), 0);
                                            const totalTSku = extraRows.reduce((s, r) => s + (Number(r.t_sku) || 0), 0);
                                            return totalTSku > 0 ? ((totalTMr * 100) / totalTSku).toFixed(1) : '0.0';
                                        })()}%
                                    </Text>
                                    <Text style={[styles.footerCell, { width: 80, textAlign: 'right', fontWeight: '600', color: '#dc2626' }]}>
                                        {extraRows.reduce((s, r) => {
                                            const tSku = Number(r.t_sku) || 0;
                                            const tMr = Number(r.t_mr) || 0;
                                            const tFr = Number(r.t_fr) || 0;
                                            return s + (tSku - (tMr + tFr));
                                        }, 0)}
                                    </Text>
                                </View>
                            </View>
                        </ScrollView>
                    </View>
                )}
            </ScrollView>
        </SafeAreaView>
    );
}

function SettingsTab() {

    const [skuName, setSkuName] = useState('');
    const [skuSeq, setSkuSeq] = useState('');
    const [workers, setWorkers] = useState<Array<{ id: number; username: string; location: string | null }>>([]);
    const [newWorker, setNewWorker] = useState<{ username: string; password: string; location?: string }>({ username: '', password: '', location: '' });
    const [uploadingBg, setUploadingBg] = useState(false);

    useEffect(() => { (async () => setWorkers(await getWorkerDetails()))(); }, []);

    async function pickAndUploadBg() {
        try {
            const result = await ImagePicker.launchImageLibraryAsync({
                mediaTypes: ImagePicker.MediaTypeOptions.Images,
                allowsEditing: true,
                quality: 1,
            });
            if (!result.canceled) {
                setUploadingBg(true);
                const url = await uploadPopupBackground(result.assets[0].uri);
                if (url) Alert.alert('Success', 'Background updated.');
                else throw new Error('Upload failed');
            }
        } catch (e) {
            Alert.alert('Error', 'Failed to upload image.');
        } finally {
            setUploadingBg(false);
        }
    }

    async function addSku() {
        const seq = Math.max(1, Number(skuSeq) || 0);
        await setSkuSequence(skuName.trim(), seq);
        setSkuName(''); setSkuSeq('');
    }

    async function addWorker() {
        if (!newWorker.username || !newWorker.password) return;
        const { createUser } = await import('../repositories/users');
        await createUser({ username: newWorker.username, password: newWorker.password, role: 'worker', location: newWorker.location });
        setWorkers(await getWorkerDetails());
        setNewWorker({ username: '', password: '', location: '' });
    }

    async function clearData() {
        try {
            const { Alert } = await import('react-native');
            Alert.alert('Confirm', 'This will remove all users (except admins) and all submissions. SKU names/sequence will be kept. Continue?', [
                { text: 'Cancel', style: 'cancel' },
                {
                    style: 'destructive', onPress: async () => {
                        try {
                            // TODO: replace with supabase calls
                            /* await db.runAsync('BEGIN');
                            await db.runAsync(`DELETE FROM submission_lines`);
                            await db.runAsync(`DELETE FROM submissions`);
                            await db.runAsync(`DELETE FROM worker_rates`);
                            await db.runAsync(`DELETE FROM users WHERE role <> 'admin'`);
                            await db.runAsync('COMMIT'); */
                            setWorkers(await getWorkerDetails());
                            Alert.alert('Done', 'Cleared users and data; kept SKU names and sequence.');
                        } catch (e) {
                            // await db.runAsync('ROLLBACK');
                            Alert.alert('Failed', String((e as any)?.message || e));
                        }
                    }
                }
            ]);
        } catch { }
    }

    return (
        <SafeAreaView style={{ flex: 1, backgroundColor: '#fff', padding: 16 }}>
            <Text style={{ fontSize: 16, fontWeight: '600', marginBottom: 8 }}>Settings</Text>
            <View style={{ borderWidth: 1, borderColor: '#e5e7eb', borderRadius: 12, padding: 12, marginBottom: 12 }}>
                <Text style={{ fontWeight: '600', marginBottom: 8 }}>Add SKU</Text>
                <LabeledInput label="SKU Name" value={skuName} onChangeText={setSkuName} />
                <LabeledInput label="Position (Seq)" value={skuSeq} onChangeText={setSkuSeq} keyboardType="numeric" />
                <Pressable onPress={addSku} style={{ marginTop: 8, padding: 10, backgroundColor: '#0ea5e9', borderRadius: 8 }}><Text style={{ color: 'white', textAlign: 'center' }}>Add</Text></Pressable>
            </View>

            <View style={{ borderWidth: 1, borderColor: '#e5e7eb', borderRadius: 12, padding: 12, marginBottom: 12 }}>
                <Text style={{ fontWeight: '600', marginBottom: 8 }}>Add Worker</Text>
                <LabeledInput label="Username" value={newWorker.username} onChangeText={(t) => setNewWorker({ ...newWorker, username: t })} />
                <LabeledInput label="Password" value={newWorker.password} onChangeText={(t) => setNewWorker({ ...newWorker, password: t })} secureTextEntry />
                <LocationPicker label="Location (optional)" value={newWorker.location || ''} onChange={(t) => setNewWorker({ ...newWorker, location: t })} placeholder="Select Location" />
                <Pressable onPress={addWorker} style={{ marginTop: 8, padding: 10, backgroundColor: '#10b981', borderRadius: 8 }}><Text style={{ color: 'white', textAlign: 'center' }}>Create Worker</Text></Pressable>
            </View>

            <View style={{ borderWidth: 1, borderColor: '#e5e7eb', borderRadius: 12, padding: 12, marginBottom: 12 }}>
                <Text style={{ fontWeight: '600', marginBottom: 8 }}>Appearance</Text>
                <Text style={{ color: '#4b5563', marginBottom: 8, fontSize: 13 }}>Standard background for worker popups.</Text>
                <Pressable onPress={pickAndUploadBg} style={{ padding: 10, backgroundColor: '#8b5cf6', borderRadius: 8 }}>
                    <Text style={{ color: 'white', textAlign: 'center' }}>{uploadingBg ? 'Uploading...' : 'Upload Popup Background'}</Text>
                </Pressable>
            </View>

            <View style={{ borderWidth: 1, borderColor: '#e5e7eb', borderRadius: 12, padding: 12 }}>
                <Text style={{ fontWeight: '600', marginBottom: 8 }}>Workers</Text>
                <ScrollView style={{ maxHeight: 300 }}>
                    {workers.map((w) => (
                        <View key={w.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 6 }}>
                            <Text style={{ width: 120 }}>{w.username}</Text>
                            <View style={{ flex: 1 }}>
                                <LocationPicker label="" value={w.location ?? ''} onChange={async (t) => { await updateUserLocation(w.id, t); }} placeholder="No Loc" />
                            </View>
                            <Pressable onPress={async () => { await deleteUser(w.id); setWorkers(await getWorkerDetails()); }} style={{ paddingHorizontal: 10, paddingVertical: 8, backgroundColor: '#ef4444', borderRadius: 8 }}><Text style={{ color: 'white' }}>Remove</Text></Pressable>
                        </View>
                    ))}
                </ScrollView>
            </View>

            <View style={{ borderWidth: 1, borderColor: '#fee2e2', backgroundColor: '#fff1f2', borderRadius: 12, padding: 12, marginTop: 12 }}>
                <Text style={{ fontWeight: '700', color: '#991b1b', marginBottom: 8 }}>Danger zone</Text>
                <Text style={{ color: '#7f1d1d', marginBottom: 8 }}>Clear all users (except admins) and all submissions. SKU names/sequence remain.</Text>
                <Pressable onPress={clearData} style={{ padding: 10, backgroundColor: '#dc2626', borderRadius: 8 }}><Text style={{ color: 'white', textAlign: 'center' }}>Clear Users and Data</Text></Pressable>
            </View>
        </SafeAreaView>
    );
}

function WorkersTab() {

    const today = new Date().toISOString().slice(0, 10);
    const [currentSubmissionId, setCurrentSubmissionId] = useState<number | null>(null);
    const [rows, setRows] = useState<Array<{ id: number; worker: string; submitted: number }>>([]);
    const [selectedWorker, setSelectedWorker] = useState<number | null>(null);
    const [approvalData, setApprovalData] = useState<any[]>([]);
    const [showApprovalTable, setShowApprovalTable] = useState(false);
    const [hideComm, setHideComm] = useState(false);

    useEffect(() => { (async () => setRows(await fetchTodaySubmissionStatus(today)))(); }, []);

    async function loadApprovalData(workerId: number) {
        const { fetchDetailedSubmissionForApproval, findSubmissionId } = await import('../repositories/submissions');
        const sid = await findSubmissionId(workerId, today);

        if (sid) {
            const data = await fetchDetailedSubmissionForApproval(sid);
            setApprovalData(data);
            setCurrentSubmissionId(sid);
            setShowApprovalTable(true);
        }
    }

    const handleApprovalChange = (rowIndex: number, key: string, value: string) => {
        const newData = [...approvalData];
        const row = { ...newData[rowIndex] };

        if (key === 'order_qty') {
            row.order_qty = value;
        } else {
            const val = Number(value) || 0;
            (row as any)[key] = val;
        }

        // Recalculate derived fields if inputs change
        if (['sku', 'mr', 'fr'].includes(key)) {
            const s = Number(row.sku) || 0;
            const m = Number(row.mr) || 0;
            const f = Number(row.fr) || 0;
            const rate = Number(row.retail_rate) || 0;
            const dbRate = Number(row.db_rate) || 0;

            // Sale = SKU - (MR + FR)
            row.sale = s - (m + f);

            // Sale Amount = Sale * Retail Rate (presumed correct)
            row.sale_amount = Number((row.sale * rate).toFixed(2));

            // Update MR VALUE and FR VALUE using DB Rate
            row.mr_value = Number((m * dbRate).toFixed(2));
            row.fr_value = Number((f * dbRate).toFixed(2));

            // Percentage = (MR * 100) / SKU
            if (s > 0) {
                row.percentage = Number(((m * 100.0) / s).toFixed(2));
            } else {
                row.percentage = 0;
            }

            // Recalculate DB Comm Value = Sale * DB Comm Rate
            const dbComRate = Number(row.db_com) || 0;
            row.db_comm_value = Number((row.sale * dbComRate).toFixed(2));

            // Recalculate Self Comm Value = Sale * Self Rate
            const selfRate = Number(row.self) || 0;
            row.self_comm_value = Number((row.sale * selfRate).toFixed(2));
        }

        newData[rowIndex] = row;
        setApprovalData(newData);
    };

    async function saveApprovalChanges() {
        if (!currentSubmissionId) return;
        try {
            const { upsertSubmissionLineFull, updateSubmissionTotals, updateSubmissionPayments } = await import('../repositories/submissions');

            // Save each line
            for (const r of approvalData) {
                await upsertSubmissionLineFull(currentSubmissionId, {
                    name: r.sku_name,
                    sku: r.sku,
                    mr: r.mr,
                    fr: r.fr,
                    sale: r.sale,
                    amount: r.sale_amount,
                    delb_rate: r.retail_rate,
                    ordering: r.order_qty
                });
            }

            // Calculate totals
            const totals = approvalData.reduce((acc, r) => ({
                sku: acc.sku + (Number(r.sku) || 0),
                mr: acc.mr + (Number(r.mr) || 0),
                fr: acc.fr + (Number(r.fr) || 0),
                sale: acc.sale + (Number(r.sale) || 0),
                amount: acc.amount + (Number(r.sale_amount) || 0)
            }), { sku: 0, mr: 0, fr: 0, sale: 0, amount: 0 });

            await updateSubmissionTotals(currentSubmissionId, totals);

            Alert.alert('Success', 'Submission updated');
            // Refresh list
            setRows(await fetchTodaySubmissionStatus(today));
        } catch (e) {
            console.error(e);
            Alert.alert('Error', 'Failed to save changes');
        }
    }

    return (
        <SafeAreaView style={{ flex: 1, backgroundColor: '#fff' }}>
            <View style={{ padding: 12, borderBottomWidth: 1, borderColor: '#eee' }}>
                <Text style={{ fontSize: 16, fontWeight: '600' }}>Workers • {today}</Text>
            </View>
            <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: 12 }}>
                <GridHeader columns={[{ key: 'worker', title: 'Worker', width: 120 }, { key: 'status', title: 'Status', width: 80 }, { key: 'actions', title: 'Actions', width: 100 }]} />
                {rows.map((r, idx) => (
                    <GridRow
                        key={r.id}
                        rowIndex={idx}
                        columns={[
                            { key: 'worker', title: 'Worker', width: 120, editable: false },
                            { key: 'status', title: 'Status', width: 80, editable: false },
                            { key: 'actions', title: 'Actions', width: 100, editable: false }
                        ]}
                        row={{
                            worker: r.worker,
                            status: r.submitted ? 'Submitted' : 'Not submitted',
                            actions: r.submitted ? 'View Details' : 'No Data'
                        } as any}
                        onChange={() => { }}
                    />
                ))}

                {rows.map((r, idx) => (
                    <View key={`actions-${r.id}`} style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 8, borderBottomWidth: 1, borderColor: '#f0f0f0' }}>
                        <Text style={{ width: 120, fontSize: 12 }}>{r.worker}</Text>
                        <Text style={{ width: 80, fontSize: 12, color: r.submitted ? '#10b981' : '#ef4444' }}>
                            {r.submitted ? 'Submitted' : 'Not submitted'}
                        </Text>
                        <Pressable
                            onPress={() => r.submitted && loadApprovalData(r.id)}
                            disabled={!r.submitted}
                            style={{
                                width: 100,
                                padding: 6,
                                backgroundColor: r.submitted ? '#3b82f6' : '#9ca3af',
                                borderRadius: 4,
                                alignItems: 'center'
                            }}
                        >
                            <Text style={{ color: 'white', fontSize: 10 }}>
                                {r.submitted ? 'View Details' : 'No Data'}
                            </Text>
                        </Pressable>
                    </View>
                ))}
            </ScrollView>

            {showApprovalTable && (
                <View style={{
                    position: 'absolute',
                    top: 0,
                    left: 0,
                    right: 0,
                    bottom: 0,
                    backgroundColor: 'rgba(0,0,0,0.5)',
                    justifyContent: 'center',
                    alignItems: 'center',
                    zIndex: 1000
                }}>
                    <View style={{
                        backgroundColor: 'white',
                        width: '95%',
                        height: '90%',
                        borderRadius: 12,
                        padding: 16
                    }}>
                        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
                            <Text style={{ fontSize: 18, fontWeight: '600' }}>Detailed Submission Review</Text>
                            <View style={{ flexDirection: 'row', gap: 10 }}>
                                <Pressable
                                    onPress={() => setHideComm(!hideComm)}
                                    style={{ padding: 8, backgroundColor: '#6366f1', borderRadius: 6 }}
                                >
                                    <Text style={{ color: 'white' }}>{hideComm ? 'Show Details' : 'Hide Details'}</Text>
                                </Pressable>
                                <Pressable
                                    onPress={saveApprovalChanges}
                                    style={{ padding: 8, backgroundColor: '#10b981', borderRadius: 6 }}
                                >
                                    <Text style={{ color: 'white', fontWeight: 'bold' }}>Save Changes</Text>
                                </Pressable>
                                <Pressable
                                    onPress={() => setShowApprovalTable(false)}
                                    style={{ padding: 8, backgroundColor: '#ef4444', borderRadius: 6 }}
                                >
                                    <Text style={{ color: 'white' }}>Close</Text>
                                </Pressable>
                            </View>
                        </View>

                        <ScrollView horizontal style={{ flex: 1 }} bounces={false}>
                            <View style={{ minWidth: 1200 }}>
                                <GridHeader columns={[
                                    { key: 'sku_name', title: 'SKU Name', width: 100 },
                                    { key: 'sku', title: 'SKU', width: 60, align: 'right' as const },
                                    { key: 'mr', title: 'MR', width: 60, align: 'right' as const },
                                    { key: 'fr', title: 'FR', width: 60, align: 'right' as const },
                                    { key: 'sale', title: 'SALE', width: 60, align: 'right' as const },
                                    { key: 'mr_value', title: 'MR VALUE', width: 80, align: 'right' as const },
                                    { key: 'fr_value', title: 'FR VALUE', width: 80, align: 'right' as const },
                                    { key: 'sale_amount', title: 'SALE AMOUNT', width: 100, align: 'right' as const },
                                    { key: 'db_comm_value', title: 'DB COMM', width: 90, align: 'right' as const },
                                    { key: 'self_comm_value', title: 'SELF COMM', width: 90, align: 'right' as const },
                                    { key: 'percentage', title: '%', width: 60, align: 'right' as const },
                                    { key: 'order_qty', title: 'ORDER', width: 60, align: 'right' as const }
                                ].filter(c => !hideComm || !['mr_value', 'fr_value', 'db_comm_value', 'self_comm_value'].includes(c.key))} />
                                <ScrollView style={{ maxHeight: 500 }} nestedScrollEnabled>
                                    {approvalData.map((row, idx) => (
                                        <GridRow
                                            key={idx}
                                            rowIndex={idx}
                                            columns={[
                                                { key: 'sku_name', title: 'SKU Name', width: 100, editable: false },
                                                { key: 'sku', title: 'SKU', width: 60, align: 'right' as const, keyboard: 'numeric' as const, backgroundColor: '#f3f0ff' },
                                                { key: 'mr', title: 'MR', width: 60, align: 'right' as const, keyboard: 'numeric' as const, backgroundColor: '#f3f0ff' },
                                                { key: 'fr', title: 'FR', width: 60, align: 'right' as const, keyboard: 'numeric' as const, backgroundColor: '#f3f0ff' },
                                                { key: 'sale', title: 'SALE', width: 60, align: 'right' as const, editable: false },
                                                { key: 'mr_value', title: 'MR VALUE', width: 80, align: 'right' as const, editable: false },
                                                { key: 'fr_value', title: 'FR VALUE', width: 80, align: 'right' as const, editable: false },
                                                { key: 'sale_amount', title: 'SALE AMOUNT', width: 100, align: 'right' as const, editable: false },
                                                { key: 'db_comm_value', title: 'DB COMM', width: 90, align: 'right' as const, editable: false },
                                                { key: 'self_comm_value', title: 'SELF COMM', width: 90, align: 'right' as const, editable: false },
                                                { key: 'percentage', title: '%', width: 60, align: 'right' as const, editable: false },
                                                { key: 'order_qty', title: 'ORDER', width: 60, align: 'right' as const, keyboard: 'numeric' as const, backgroundColor: '#f3f0ff' }
                                            ].filter(c => !hideComm || !['mr_value', 'fr_value', 'db_comm_value', 'self_comm_value'].includes(c.key))}
                                            row={row}
                                            onChange={(k, v) => handleApprovalChange(idx, k, v)}
                                        />
                                    ))}
                                </ScrollView>
                            </View>
                        </ScrollView>
                    </View>
                </View>
            )}
        </SafeAreaView>
    );
}

function RankingTab() {

    const [date, setDate] = useState<Date | null>(null);
    const [showPicker, setShowPicker] = useState<boolean>(false);
    const [rows, setRows] = useState<any[]>([]);
    async function refresh(d: Date | null = date) {
        const day = d ? d.toISOString().slice(0, 10) : null;
        setRows(await fetchMrRanking(day));
    }
    useEffect(() => { void refresh(null); }, []);
    useEffect(() => { void refresh(date); }, [date]);
    return (
        <SafeAreaView style={{ flex: 1, backgroundColor: '#fff' }}>
            <View style={{ padding: 12, borderBottomWidth: 1, borderColor: '#eee', flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                <Text style={{ fontSize: 16, fontWeight: '600' }}>MR% Ranking (lower is better)</Text>
                <Pressable onPress={() => setShowPicker(true)} style={{ paddingHorizontal: 12, paddingVertical: 8, borderWidth: 1, borderColor: '#cbd5e1', borderRadius: 999 }}>
                    <Text>{date ? date.toLocaleDateString() : 'All dates'}</Text>
                </Pressable>
                {showPicker ? (<DateTimePicker value={date ?? new Date()} mode="date" onChange={(e: any, d?: Date) => { setShowPicker(false); if (d) setDate(d); }} />) : null}
            </View>
            <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: 12 }}>
                <GridHeader columns={[{ key: 'rank', title: '#', width: 40 }, { key: 'worker', title: 'Worker', width: 120 }, { key: 'mr_total', title: 'MR', width: 60, align: 'right' as const }, { key: 'sku_total', title: 'SKU', width: 60, align: 'right' as const }, { key: 'mr_percent', title: 'MR%', width: 60, align: 'right' as const }]} />
                {rows.map((r, idx) => (
                    <GridRow key={r.user_id} columns={[{ key: 'rank', title: '#', width: 40, editable: false }, { key: 'worker', title: 'Worker', width: 120, editable: false }, { key: 'mr_total', title: 'MR', width: 60, align: 'right' as const, editable: false }, { key: 'sku_total', title: 'SKU', width: 60, align: 'right' as const, editable: false }, { key: 'mr_percent', title: 'MR%', width: 60, align: 'right' as const, editable: false }]} row={{ rank: idx + 1, worker: r.worker, mr_total: r.mr_total, sku_total: r.sku_total, mr_percent: r.mr_percent.toFixed(2) } as any} rowIndex={idx} onChange={() => { }} />
                ))}
            </ScrollView>
        </SafeAreaView>
    );
}

const styles = StyleSheet.create({
    container: { flex: 1, backgroundColor: '#fff' },
    headerBar: {
        paddingTop: 18,
        paddingBottom: 12,
        paddingHorizontal: 12,
        borderBottomWidth: 1,
        borderColor: '#eee',
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
    },
    headerTitle: { fontSize: 16, fontWeight: '600' },
    signOutBtn: {
        paddingHorizontal: 12,
        paddingVertical: 8,
        borderRadius: 999,
        borderWidth: 1,
        borderColor: '#cbd5e1',
        backgroundColor: '#fff',
        shadowColor: '#000',
        shadowOpacity: 0.06,
        shadowRadius: 4,
        shadowOffset: { width: 0, height: 2 },
        elevation: 2,
    },
    signOutText: { color: '#0f172a', fontWeight: '600' },
    columnToggleBtn: {
        paddingHorizontal: 12,
        paddingVertical: 8,
        borderRadius: 999,
        borderWidth: 1,
        borderColor: '#cbd5e1',
        backgroundColor: '#f8fafc',
        shadowColor: '#000',
        shadowOpacity: 0.06,
        shadowRadius: 4,
        shadowOffset: { width: 0, height: 2 },
        elevation: 2,
    },
    columnToggleText: { color: '#0f172a', fontWeight: '600', fontSize: 12 },
    gridArea: { flex: 1 },
    sheetContainer: {
        minWidth: 1100,
        flex: 1,
        backgroundColor: '#fff',
        borderWidth: 1,
        borderColor: '#d1d5db',
        borderRadius: 12,
        overflow: 'hidden',
    },
    footerRow: {
        flexDirection: 'row',
        borderTopWidth: 1,
        borderColor: '#ddd',
        height: 40,
        alignItems: 'center',
    },
    footerCell: { paddingHorizontal: 8 },
    totalsRow: {
        flexDirection: 'row',
        borderTopWidth: 2,
        borderColor: '#333',
        backgroundColor: '#f8f9fa',
        height: 40,
        alignItems: 'center',
    },
    totalsCell: {
        paddingHorizontal: 8,
        fontSize: 14,
        borderRightWidth: 1,
        borderColor: '#ddd',
        height: 40,
        textAlignVertical: 'center',
    },
});



