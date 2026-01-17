import { useEffect, useMemo, useState, useRef, useCallback } from 'react';
import { SafeAreaView, View, StyleSheet, Text, ScrollView, Pressable, Modal, ImageBackground, TextInput, KeyboardAvoidingView, Platform, Keyboard, Dimensions } from 'react-native';
import { PanGestureHandler, State } from 'react-native-gesture-handler';
import { LinearGradient } from 'expo-linear-gradient';
import DateTimePicker from '@react-native-community/datetimepicker';
import { GridHeader } from '../components/grid/GridHeader';
import { GridRow } from '../components/grid/GridRow';
import { useAuth } from '../auth/AuthContext';
import { LabeledInput } from '../components/ui/LabeledInput';

import { insertSubmission, getSubmissionLinesForDate, getAdminOrdersForLocation, fetchLastSubmissionLines, fetchDetailedWorkerSubmission, fetchLastClosingBalance } from '../repositories/submissions';
import { getWorkerRates, getSkuSequence, getWorkerDbRates } from '../repositories/rates';
import { getPopupBackgroundUrl } from '../repositories/settings';
import { Feather, FontAwesome5, MaterialIcons } from '@expo/vector-icons';
import { StatusBar } from 'expo-status-bar';

type Line = {
    name: string;
    sku?: number;
    mr?: number;
    fr?: number;
    delbRate?: number;
    sale?: number;
    amount?: number;
    percent?: string;
    order?: string;
};

const COLUMNS = [
    { key: 'name', title: 'SKU', width: 120, onPressKey: '__openModal', editable: false, color: '#2563eb', fontWeight: '700' as const },
    { key: 'sku', title: 'SKU', width: 60, align: 'right' as const, keyboard: 'numeric' as const, backgroundColor: '#f8fafc' },
    { key: 'mr', title: 'MR', width: 60, align: 'right' as const, keyboard: 'numeric' as const, color: '#dc2626', backgroundColor: '#fef2f2' },
    { key: 'fr', title: 'FR', width: 60, align: 'right' as const, keyboard: 'numeric' as const, backgroundColor: '#f8fafc' },
    { key: 'sale', title: 'SALE', width: 70, align: 'right' as const, editable: false, fontWeight: '600' as const, color: '#0891b2' },
    { key: 'amount', title: 'AMT', width: 90, align: 'right' as const, editable: false, fontWeight: '700' as const, color: '#059669' },
    { key: 'percent', title: '%', width: 60, align: 'right' as const, editable: false, color: '#6b7280' },
    { key: 'order', title: 'ORD', width: 60, align: 'right' as const, color: '#d97706' },
];

const DEFAULT_SKUS: string[] = [
    'LARGE 350', 'ECO 800', 'HALF 150', 'POP 500', 'BR 400', 'FRT 200', 'H ATTA 200', 'MD 200', 'MG 400', 'WW 450', 'WW 250', 'H SLICE 450', '600 GM', 'BR 200', 'POP 250', 'MG 200', 'ATTA 400', 'BUN 70', 'A.KULCHA', 'M.KULCHA', 'BUR 200', 'BUR 100', 'PAV 250', 'GAR 300', 'BOMB.PAV', 'VAN 50', 'CHO 50', 'M PIZZA 150', 'M BUN', 'SLICE', "D'nt Worry", 'FINGER', 'TOAST', 'C.ROLL'
];

// Helper function to get day of week
const getDayOfWeek = (date: Date): string => {
    const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    return days[date.getDay()];
};

// Function to get the correct image for each SKU
const getSkuImage = (skuName?: string) => {
    const cleanName = skuName?.trim();
    if (!cleanName) return require('../assets/icon.png');
    // console.log(`[Worker] Image lookup for: '${skuName}' -> '${cleanName}'`);

    // Map SKU names to their corresponding images (only for files that actually exist)
    const skuImageMap: { [key: string]: any } = {
        'LARGE 350': require('../assets/SKUs/Large 350.png'),
        'ECO 800': require('../assets/SKUs/Economy800.jpg'),
        'HALF 150': require('../assets/SKUs/HALF150.jpg'),
        'BR 400': require('../assets/SKUs/BR 400.png'),
        'FRT 200': require('../assets/SKUs/FRT 200.png'),
        'H ATTA 200': require('../assets/SKUs/halfAtta200.png'),
        'MG 400': require('../assets/SKUs/MG 400.png'),
        'WW 450': require('../assets/SKUs/VV 450.png'), // Using VV 450 image for WW 450
        'WW 250': require('../assets/SKUs/WW250.png'),
        'H SLICE 450': require('../assets/SKUs/H SLICE 450.png'),
        '600 GM': require('../assets/SKUs/600 GM.png'),
        'BR 200': require('../assets/SKUs/BR200 copy.png'),
        'POP 250': require('../assets/SKUs/POP250.jpg'),
        'POP 500': require('../assets/SKUs/pop_500.png'),
        'MG 200': require('../assets/SKUs/MG_200.jpg'),
        'ATTA 400': require('../assets/SKUs/AT 400.png'),
        'BUN 70': require('../assets/SKUs/BUN70.png'),
        'A.KULCHA': require('../assets/SKUs/AK.png'),
        'M.KULCHA': require('../assets/SKUs/MK.png'),
        'BUR 200': require('../assets/SKUs/BUR200.png'),
        'BUR 100': require('../assets/SKUs/Burger100.png'),
        'PAV 250': require('../assets/SKUs/LADI PAV.png'),
        'BOMB.PAV': require('../assets/SKUs/PAV250.png'),
        'VAN 50': require('../assets/SKUs/V450.png'),
        'CHO 50': require('../assets/SKUs/CHD50.png'),
        'M PIZZA 150': require('../assets/SKUs/MP150.png'),
        'M BUN': require('../assets/SKUs/M.BUN.jpg'),
        'SLICE': require('../assets/SKUs/H SLICE 450.png'),
        "D'nt Worry": require('../assets/SKUs/Dont Worry.jpg'),
        'FINGER': require('../assets/SKUs/MP150.png'),
        'TOAST': require('../assets/SKUs/MP150.png'), // Using MP150 image for TOAST
        'C.ROLL': require('../assets/SKUs/MP150.png'), // Using MP150 image for C.ROLL
    };

    return skuImageMap[cleanName] || require('../assets/icon.png');
};

// Helper function to recalculate amounts for a row (moved outside component for stability)

// Stable no-op function for GridRow
const NO_OP = () => { };

// Helper function to recalculate amounts for a row (moved outside component for stability)
const recalculateRowAmounts = (row: Line, dbRates: Record<string, number>): Line => {
    // User requested formula: Sale = SKU - (MR + FR)
    // And immediate calculation when any field is entered. 
    // This logic does exactly that (subtracts 0 if empty).
    const sale = (Number(row.sku) || 0) - (Number(row.mr) || 0) - (Number(row.fr) || 0);
    const dbRate = dbRates[row.name] || 0;
    const amount = Number((sale * dbRate).toFixed(3));

    // Calculate percentage: (mrValue * 100) / amount
    // mrValue = mr * dbRate
    const mrVal = Number(row.mr) || 0;
    const mrValue = mrVal * dbRate;

    // Avoid division by zero if amount is 0
    // If amount is 0, percentage is technically undefined/infinite, but we default to 0 for UI cleanly.
    // Or if sale implies 0, maybe we should use 0.
    const percentVal = amount !== 0 ? ((mrValue * 100.0) / amount).toFixed(2) : '0.00';
    const percentStr = `${percentVal}%`;

    return { ...row, sale: sale, amount: amount, percent: percentStr };
};

export default function Worker() {
    const { logout, user } = useAuth();
    const [date, setDate] = useState<Date>(new Date());
    const [showPicker, setShowPicker] = useState<boolean>(false);
    const [skuList, setSkuList] = useState<string[]>(DEFAULT_SKUS);
    const [rows, setRows] = useState<Line[]>(() =>
        DEFAULT_SKUS.map((name) => ({
            name,
            sku: 0,
            mr: 0,
            fr: 0,
            delbRate: 0,
            sale: 0,
            amount: 0,
            percent: '0%',
            order: ''
        }))
    );
    const [dbRates, setDbRates] = useState<Record<string, number>>({});
    const [refreshTrigger, setRefreshTrigger] = useState(0);
    const [modalRow, setModalRow] = useState<Line | null>(null);
    const [modalIndex, setModalIndex] = useState<number | null>(null);
    const [currentSkuIndex, setCurrentSkuIndex] = useState<number>(0);
    const [focusedCell, setFocusedCell] = useState<{ rowIndex: number, columnIndex: number } | null>(null);
    const [isKeyboardVisible, setKeyboardVisible] = useState(false);
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [submitSuccess, setSubmitSuccess] = useState(false);
    const gridRefs = useRef<{ [key: string]: any }>({});
    const mainScrollRef = useRef<ScrollView>(null);
    const mainContentScrollRef = useRef<ScrollView>(null);
    const dbRatesRef = useRef<Record<string, number>>({});
    const isInitializing = useRef<boolean>(true);
    const screenWidth = Dimensions.get('window').width;
    const [customBg, setCustomBg] = useState<string | null>(null);

    useEffect(() => {
        (async () => {
            const url = getPopupBackgroundUrl();
            // Check if custom bg exists
            try {
                const res = await fetch(url, { method: 'HEAD' });
                if (res.ok) {
                    // If it's the default placeholder or similar, we might need care, but assuming standard usage
                    setCustomBg(`${url}?t=${Date.now()}`);
                }
            } catch (e) {
                // console.log('No custom bg found');
            }
        })();
    }, []);



    // Keyboard visibility listeners
    useEffect(() => {
        const keyboardDidShowListener = Keyboard.addListener('keyboardDidShow', () => {
            setKeyboardVisible(true);
            // Scroll to payment section when keyboard appears
            setTimeout(() => {
                // mainContentScrollRef.current?.scrollToEnd({ animated: true }); 
                // Removed auto scroll to end as it can be annoying if user is editing a cell in the middle
            }, 100);
        });
        const keyboardDidHideListener = Keyboard.addListener('keyboardDidHide', () => {
            setKeyboardVisible(false);
        });

        return () => {
            keyboardDidShowListener?.remove();
            keyboardDidHideListener?.remove();
        };
    }, []);

    // Handle swipe gestures for horizontal navigation
    const handleSwipeGesture = (event: any) => {
        const { translationX, state } = event.nativeEvent;

        if (state === State.END) {
            const swipeThreshold = 30; // Minimum distance to trigger swipe

            if (translationX > swipeThreshold) {
                // Swipe right - go to previous SKU
                setCurrentSkuIndex(Math.max(0, currentSkuIndex - 1));
            } else if (translationX < -swipeThreshold) {
                // Swipe left - go to next SKU
                setCurrentSkuIndex(Math.min(rows.length - 1, currentSkuIndex + 1));
            }
        }
    };

    // Navigation functions
    const goToPrevious = () => {
        setCurrentSkuIndex(Math.max(0, currentSkuIndex - 1));
    };

    const goToNext = () => {
        setCurrentSkuIndex(Math.min(rows.length - 1, currentSkuIndex + 1));
    };

    // Define the exact extra products we want to show - ONLY these 6
    const allowedExtraProducts = ['M BUN', 'SLICE', "D'nt Worry", 'FINGER', 'TOAST', 'C.ROLL'];

    // Partition SKUs into main (up to M PIZZA 150) and extra products
    const mp150IndexInDefault = DEFAULT_SKUS.findIndex((n) => n === 'M PIZZA 150');
    const mainSkuNamesDefault = mp150IndexInDefault >= 0 ? DEFAULT_SKUS.slice(0, mp150IndexInDefault + 1) : DEFAULT_SKUS;
    const mainSet = new Set(mainSkuNamesDefault);

    // Main rows: everything up to and including M PIZZA 150
    const mainRows = rows.filter((r) => mainSet.has(r.name));

    // Extra rows: Use the actual rows from state, not create new ones
    const extraRows = rows.filter((r) => allowedExtraProducts.includes(r.name));

    // Load SKU sequence (global) and reorder table for all workers
    useEffect(() => {
        (async () => {
            const seq = await getSkuSequence();
            if (seq && seq.length > 0) {
                const ordered = seq.map((s: any) => s.name);

                // Patch: Ensure WW 250 is after WW 450 if not present in DB sequence
                if (!ordered.includes('WW 250') && ordered.includes('WW 450')) {
                    const idx = ordered.indexOf('WW 450');
                    ordered.splice(idx + 1, 0, 'WW 250');
                }

                const missing = DEFAULT_SKUS.filter((n) => !ordered.includes(n));
                const list = [...ordered, ...missing];

                // Remove duplicates/typos
                const IGNORED = ['BUM 70', 'Dont Worry'];
                const uniqueList = Array.from(new Set(list)).filter(n => !IGNORED.includes(n));
                setSkuList(uniqueList);
                setRows((prev) => {
                    const byName: Record<string, Line> = {};
                    for (const r of prev) byName[r.name] = r;

                    const newRowsBase = uniqueList.map((name) => byName[name] ?? {
                        name,
                        sku: 0,
                        mr: 0,
                        fr: 0,
                        delbRate: 0,
                        sale: 0,
                        amount: 0,
                        percent: '0%',
                        order: ''
                    } as Line);

                    // Re-sort to match Grid display order: Main items first, then Extras
                    const mainPart = newRowsBase.filter(r => mainSet.has(r.name));
                    const extraPart = newRowsBase.filter(r => allowedExtraProducts.includes(r.name));
                    // Catch any leftovers that technically shouldn't exist but for safety
                    const others = newRowsBase.filter(r => !mainSet.has(r.name) && !allowedExtraProducts.includes(r.name));

                    return [...mainPart, ...extraPart, ...others];
                });
            }
            // Mark initialization as complete after SKU sequence is loaded
            if (isInitializing.current && user) {
                // Wait for other initial data to load before allowing updates
                setTimeout(() => {
                    isInitializing.current = false;
                }, 1000);
            }
        })();
    }, [user]);

    // Helper for Local Date String (YYYY-MM-DD)
    const toLocalISOString = (d: Date) => {
        const offset = d.getTimezoneOffset() * 60000;
        return new Date(d.getTime() - offset).toISOString().slice(0, 10);
    };

    // Load Data for Selected Date (Existing Submission OR New Template)
    useEffect(() => {
        if (!user) return;
        (async () => {
            try {
                const dateStr = toLocalISOString(date);
                console.log(`[Worker] Loading data for: ${dateStr}`);

                // 1. Try to fetch existing submission for this date
                const existing = await fetchDetailedWorkerSubmission(user.id, dateStr);

                if (existing) {
                    console.log(`[Worker] Found existing submission for ${dateStr}`);
                    // Populate rows with existing data
                    setRows((current) => {
                        const lineMap = new Map();
                        existing.lines.forEach(l => lineMap.set(l.name, l));

                        return current.map(r => {
                            const line = lineMap.get(r.name);
                            if (line) {
                                return {
                                    ...r,
                                    sku: Number(line.sku) || 0,
                                    mr: Number(line.mr) || 0,
                                    fr: Number(line.fr) || 0,
                                    // delbRate: We might want to keep current rate or load from line. 
                                    // Usually rate is fixed but line has it. 
                                    // For now, let's keep the rate we loaded from config (r.delbRate) unless we want historical accuracy.
                                    // The user focused on "data intact", so let's trust the saved values if possible, 
                                    // but rows are already initialized with current rates.
                                    sale: Number(line.sale) || 0,
                                    amount: Number(line.amount) || 0,
                                    order: line.ordering || ''
                                };
                            }
                            return { ...r, sku: 0, mr: 0, fr: 0, sale: 0, amount: 0, order: '' };
                        });
                    });

                    // Populate Payments
                    setCash(existing.cash || 0);
                    setOnline(existing.online || 0);
                    setPrevBalance(existing.previous_balance || 0);

                } else {
                    console.log(`[Worker] No existing submission. Loading Default/Yesterday's Supply.`);
                    // 2. No existing submission -> Reset to Defaults + Prefill Supply

                    // Reset payments
                    setCash(0);
                    setOnline(0);
                    // Leave prevBalance as is? Or reset? 
                    // Usually we might want it to carry over, but if we change dates randomly, 
                    // we probably shouldn't auto-guess unless we have a strong carry-over logic.
                    // For now, user's request is "shown there like data for that date". 
                    // If no data, maybe 0 is safe.
                    // Fetch Last Closing Balance for this user (Today's remaining due -> Tomorrow's Prev Balance)
                    const lastBalance = await fetchLastClosingBalance(user.id, dateStr);
                    setPrevBalance(Math.round(lastBalance));

                    // Fetch Yesterday's Supply
                    const d = new Date(date);
                    d.setDate(d.getDate() - 1);
                    const yesterdayStr = toLocalISOString(d);
                    const lastOrderMap = await getAdminOrdersForLocation(yesterdayStr, user.location || '');


                    setRows((current) => current.map((r) => {
                        const supply = lastOrderMap[r.name];
                        // Reset everything but prefill SKU
                        const rawRow = {
                            ...r,
                            sku: supply !== undefined ? supply : 0,
                            mr: 0,
                            fr: 0,
                            sale: 0,
                            amount: 0,
                            order: ''
                        };
                        // Calculate amount instantly using latest DB rates
                        return recalculateRowAmounts(rawRow, dbRatesRef.current);
                    }));
                }


            } catch (err) {
                console.error("Failed to load worker data:", err);
            }
        })();
    }, [user, date]);
    // Wait, if I change date, I might want to see *that* date's data. 
    // But currently we don't have "fetchSubmissionForDate" filling the rows? 
    // The rows are initialized to 0.
    // If I keep it as [user], it runs once.
    // The user's prompt "todays order will be auto populated to next days SKU column" implies a flow for NEW submissions.


    // Load delivery rates from admin configuration for this worker
    useEffect(() => {
        if (!user) return;
        (async () => {
            const rates = await getWorkerRates(user.id);
            setRows((current) => current.map((r) => ({ ...r, delbRate: rates[r.name] ?? r.delbRate ?? 0 })));
        })();
    }, [user]);

    // Load DB rates from admin configuration for this worker
    useEffect(() => {
        if (!user) return;
        (async () => {
            try {
                const dbRatesData = await getWorkerDbRates(user.id);

                if (Object.keys(dbRatesData).length === 0) {
                    console.warn('[Worker] WARNING: No DB rates found in database for worker ID:', user.id);
                }

                dbRatesRef.current = dbRatesData; // Update ref immediately
                setDbRates(dbRatesData);

                // Recalculate amounts when DB rates are loaded (only if rows exist)
                setRows((current) => {
                    if (current.length === 0) return current;
                    return current.map((r) => recalculateRowAmounts(r, dbRatesData));
                });
            } catch (error) {
                console.error('[Worker] Error loading DB rates:', error);
            }
        })();
    }, [user]);

    // COMMENTED OUT: Real-time sync of CURRENT day orders to CURRENT day SKU.
    // This logic seems incorrect if "Today's Order = Tomorrow's SKU".
    // If enabled, this overwrites SKU with Today's Order, which is not desired for Tomorrow's SKU flow.
    /*
    useEffect(() => {
        if (!user?.location || isInitializing.current) return;
        (async () => {
            try {
                const adminOrders = await getAdminOrdersForLocation(
                    toLocalISOString(date),
                    user.location!
                );

                if (Object.keys(adminOrders).length > 0) {
                    setRows((current) => {
                         // ... logic ...
                         return current;
                    });
                }
            } catch (error) {
                console.error('Failed to load admin orders:', error);
            }
        })();
    }, [user?.location, date, refreshTrigger]);
    */

    // Real-time refresh mechanism to check for admin order changes
    // Only keeping this if it's meant to sync updates to the *Previous* Day's orders (Fixing SKU).
    // But the original code was querying `date` (Today).
    // I will comment this out for now to ensure stable testing of the "Yesterday -> As SKU" flow.
    /*
    useEffect(() => {
        if (!user?.location || isInitializing.current) return;

        const interval = setInterval(async () => {
            // ...
        }, 5000); 

        return () => clearInterval(interval);
    }, [user?.location, date]);
    */

    const totals = useMemo(() => {
        const calculateTotals = (currentRows: Line[]) => {
            return currentRows.reduce((acc, r) => {
                const mr = Number(r.mr) || 0;
                // For mrValue calculation, we need dbRate. Since it's not in Line, we fetch from dbRates state using the closure.
                // However, amount is already calculated as sale * dbRate.
                // We can't back-calculate dbRate safely from amount/sale easily if sale is 0.
                // Best is to look up dbRate.
                const dbRate = dbRates[r.name] || 0;
                const mrValue = mr * dbRate;

                return {
                    sku: acc.sku + (Number(r.sku) || 0),
                    mr: acc.mr + mr,
                    fr: acc.fr + (Number(r.fr) || 0),
                    sale: acc.sale + (Number(r.sale) || 0),
                    amount: acc.amount + (Number(r.amount) || 0),
                    mrValue: acc.mrValue + mrValue
                };
            }, { sku: 0, mr: 0, fr: 0, sale: 0, amount: 0, mrValue: 0 });
        };

        const main = calculateTotals(mainRows);
        const extra = calculateTotals(extraRows);

        return {
            sku: main.sku,
            mr: main.mr,
            fr: main.fr,
            sale: main.sale,
            amount: main.amount,
            mrValue: main.mrValue,
            extraAmount: extra.amount,
        };
    }, [rows, mainRows, extraRows, dbRates]);

    // Calculate total percentage: (Total MR Value * 100) / Total Amount
    const totalPercentage = useMemo(() => {
        const totalAmount = totals.amount;
        if (totalAmount === 0) return '0.00';
        return ((totals.mrValue * 100) / totalAmount).toFixed(2);
    }, [totals]);

    const [prevBalance, setPrevBalance] = useState<number>(0);
    const [cash, setCash] = useState<number>(0);
    const [online, setOnline] = useState<number>(0);
    const todaysAmount = Math.round(totals.amount + totals.extraAmount);
    const totalBalance = Math.round(prevBalance + todaysAmount);
    const remainingBalance = totalBalance - (cash + online);

    const handleChange = useCallback((rowIndex: number, key: string, text: string) => {
        setSubmitSuccess(false); // Reset success state on any change
        setRows((prev) => {
            const next = [...prev];
            const row = { ...next[rowIndex] } as any;
            // numeric assignment for relevant fields
            if (key === '__openModal') {
                // Side effect inside setter logic - prefer useEffect but acceptable for modal trigger
                // We need to execute this outside the render cycle ideally.
                // But setting state inside setRows is bad.
                // We will handle __openModal separately in the GridRow callback below.
                return prev;
            } else if (['sku', 'mr', 'fr'].includes(key)) {
                row[key] = Number(text) || 0;
            } else if (key === 'order' || key === 'name') {
                row[key] = text;
            }
            // compute derived fields using helper function - use ref to get latest dbRates
            const currentDbRates = dbRatesRef.current;
            const recalculated = recalculateRowAmounts(row, currentDbRates);
            next[rowIndex] = recalculated;
            return next;
        });

        // Handle modal opening separately to avoid state set during render
        if (key === '__openModal') {
            // We can't access 'prev' here easily, but we know rowIndex
            setRows(current => {
                const r = current[rowIndex];
                setModalRow(r as any);
                setModalIndex(rowIndex);
                setCurrentSkuIndex(rowIndex);
                return current;
            });
        }
    }, []);

    // Excel-like navigation: move to next row when Enter is pressed
    const handleEnterPress = useCallback((rowIndex: number, columnIndex: number) => {
        // const nextRowIndex = rowIndex + 1;
        // if (nextRowIndex < mainRows.length + extraRows.length) {
        // Logic to focus next row's cell could be implemented if refs are managed adequately
        // For now, simpler implementation is just close keyboard or do nothing
        // because strict ref management for 100+ inputs can be laggy in RN without optimization
        // }
    }, []);

    return (
        <SafeAreaView style={styles.container}>
            <StatusBar style="light" />
            <LinearGradient colors={["#3b82f6", "#1d4ed8"]} style={styles.background}>
                {/* Header Card */}
                <View style={styles.headerDashboard}>
                    <View style={styles.headerRow}>
                        <View>
                            <Text style={styles.welcomeText}>Hello, {user?.username}</Text>
                            <Text style={styles.locationText}>{user?.location || 'No Location'}</Text>
                        </View>
                        <Pressable onPress={logout} style={styles.logoutBtn}>
                            <Feather name="log-out" size={18} color="#fff" />
                        </Pressable>
                    </View>

                    <View style={styles.dateControlRow}>
                        <Pressable onPress={() => setShowPicker(true)} style={styles.dateBadge}>
                            <Feather name="calendar" size={16} color="#2563eb" />
                            <Text style={styles.dateText}>{date.toLocaleDateString()}</Text>
                        </Pressable>
                        <View style={styles.dayBadge}>
                            <Text style={styles.dayText}>{getDayOfWeek(date)}</Text>
                        </View>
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
                </View>

                {/* Main Content Area */}
                <KeyboardAvoidingView
                    style={styles.keyboardAvoidingView}
                    behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
                    keyboardVerticalOffset={Platform.OS === 'ios' ? 0 : 40}
                >
                    <ScrollView
                        ref={mainContentScrollRef}
                        style={styles.mainScrollView}
                        contentContainerStyle={[styles.scrollContent, { paddingBottom: 300 }]}
                        keyboardShouldPersistTaps="handled"
                        showsVerticalScrollIndicator={false}
                        removeClippedSubviews={true}
                    >
                        {/* Grid Section */}
                        <View style={styles.gridContainer}>
                            <ScrollView
                                horizontal
                                showsHorizontalScrollIndicator={false}
                                contentContainerStyle={{ paddingRight: 20 }}
                            >
                                <View>
                                    <GridHeader columns={COLUMNS} />
                                    <View style={styles.rowsContainer}>
                                        {/* Main Rows */}
                                        {mainRows.map((row, idx) => {
                                            const originalIndex = rows.findIndex(r => r.name === row.name);
                                            return (
                                                <GridRow
                                                    key={row.name + idx}
                                                    columns={COLUMNS}
                                                    row={row as any}
                                                    rowIndex={originalIndex}
                                                    onChange={NO_OP}
                                                    onCellChange={handleChange}
                                                    onEnterPress={handleEnterPress}
                                                />
                                            );
                                        })}

                                        {/* Main Totals */}
                                        <View style={styles.totalsRow}>
                                            <Text style={styles.totalsLabel}>Total</Text>
                                            <Text style={styles.totalsValue}>{totals.sku}</Text>
                                            <Text style={styles.totalsValue}>{totals.mr}</Text>
                                            <Text style={styles.totalsValue}>{totals.fr}</Text>
                                            <Text style={styles.totalsValue}>{totals.sale}</Text>
                                            <Text style={[styles.totalsValue, { color: '#059669', width: 90 }]}>{totals.amount.toFixed(3)}</Text>
                                            <Text style={[styles.totalsValue, { width: 60, color: '#6b7280' }]}>{totalPercentage}%</Text>
                                            <View style={{ width: 60 }} />
                                        </View>

                                        {/* Extra Rows Section */}
                                        {extraRows.length > 0 && (
                                            <>
                                                <View style={styles.divider} />
                                                <View style={styles.extraHeader}>
                                                    <Text style={styles.extraHeaderText}>Extra Items</Text>
                                                </View>
                                                {extraRows.map((row, idx) => {
                                                    const originalIndex = rows.findIndex(r => r.name === row.name);
                                                    return (
                                                        <GridRow
                                                            key={row.name + idx}
                                                            columns={COLUMNS}
                                                            row={row as any}
                                                            rowIndex={originalIndex}
                                                            onChange={NO_OP}
                                                            onCellChange={handleChange}
                                                            onEnterPress={handleEnterPress}
                                                        />
                                                    );
                                                })}
                                                {/* Grand Total */}
                                                <View style={styles.grandTotalRow}>
                                                    <Text style={styles.grandTotalLabel}>Grand Total</Text>
                                                    <Text style={styles.grandTotalValue}>{(totals.amount + totals.extraAmount).toFixed(3)}</Text>
                                                </View>
                                            </>
                                        )}
                                    </View>
                                </View>
                            </ScrollView>
                        </View>

                        {/* Payment DashboardCard */}
                        <View style={styles.paymentCard}>
                            <View style={styles.paymentHeader}>
                                <FontAwesome5 name="cash-register" size={20} color="#64748b" />
                                <Text style={styles.paymentTitle}>Payment Summary</Text>
                            </View>

                            <View style={styles.paymentGrid}>
                                <View style={styles.paymentCol}>
                                    <View style={styles.paymentGroup}>
                                        <Text style={styles.paymentLabel}>Today's Amount</Text>
                                        <View style={[styles.paymentValueBox, { backgroundColor: '#f0f9ff', borderColor: '#bae6fd' }]}>
                                            <Text style={[styles.paymentValueText, { color: '#0284c7' }]}>{todaysAmount}</Text>
                                        </View>
                                    </View>
                                    <View style={styles.paymentGroup}>
                                        <Text style={styles.paymentLabel}>Previous Balance</Text>
                                        <TextInput
                                            value={String(prevBalance)}
                                            onChangeText={(t) => { setPrevBalance(Math.round(Number(t) || 0)); setSubmitSuccess(false); }}
                                            keyboardType="numeric"
                                            style={[styles.paymentInput, { color: '#d97706', backgroundColor: '#fffbeb' }]}
                                        />
                                    </View>
                                    <View style={styles.paymentGroup}>
                                        <Text style={styles.paymentLabel}>Total Balance</Text>
                                        <View style={[styles.paymentValueBox, { backgroundColor: '#fef2f2', borderColor: '#fecaca' }]}>
                                            <Text style={[styles.paymentValueText, { color: '#dc2626' }]}>{totalBalance}</Text>
                                        </View>
                                    </View>
                                </View>

                                <View style={styles.paymentDivider} />

                                <View style={styles.paymentCol}>
                                    <View style={styles.paymentGroup}>
                                        <Text style={styles.paymentLabel}>Cash Paid</Text>
                                        <TextInput
                                            value={String(cash)}
                                            onChangeText={(t) => { setCash(Math.round(Number(t) || 0)); setSubmitSuccess(false); }}
                                            keyboardType="numeric"
                                            style={[styles.paymentInput, { color: '#16a34a', backgroundColor: '#f0fdf4' }]}
                                        />
                                    </View>
                                    <View style={styles.paymentGroup}>
                                        <Text style={styles.paymentLabel}>Online Paid</Text>
                                        <TextInput
                                            value={String(online)}
                                            onChangeText={(t) => { setOnline(Math.round(Number(t) || 0)); setSubmitSuccess(false); }}
                                            keyboardType="numeric"
                                            style={[styles.paymentInput, { color: '#16a34a', backgroundColor: '#f0fdf4' }]}
                                        />
                                    </View>
                                    <View style={styles.paymentGroup}>
                                        <Text style={styles.paymentLabel}>Remaining Due</Text>
                                        <View style={[styles.paymentValueBox, { backgroundColor: '#fef2f2', borderColor: '#ef4444', borderStyle: 'dashed' }]}>
                                            <Text style={[styles.paymentValueText, { color: '#ef4444', fontWeight: '800' }]}>{remainingBalance}</Text>
                                        </View>
                                    </View>
                                </View>
                            </View>
                        </View>

                        {/* Submit Button */}
                        <Pressable
                            onPress={async () => {
                                if (!user || isSubmitting) return;

                                setIsSubmitting(true);
                                setSubmitSuccess(false);

                                try {
                                    const forDate = toLocalISOString(date);
                                    const dayOfWeek = getDayOfWeek(date);
                                    await insertSubmission({
                                        userId: user.id,
                                        location: user.role === 'worker' ? user.location ?? null : null,
                                        forDate,
                                        dayOfWeek,
                                        Totals: { sku: totals.sku, mr: totals.mr, fr: totals.fr, sale: totals.sale, amount: todaysAmount },
                                        Payments: { cash, online, previousBalance: prevBalance, totalDue: totalBalance, remainingDue: remainingBalance },
                                        Lines: rows.map(r => ({ name: r.name, sku: r.sku, mr: r.mr, fr: r.fr, delbRate: r.delbRate, dbRate: dbRates[r.name] || 0, sale: r.sale, amount: r.amount, order: r.order })),
                                    });

                                    setSubmitSuccess(true);
                                    // Scroll to top
                                    mainContentScrollRef.current?.scrollTo({ y: 0, animated: true });

                                } catch (error) {
                                    console.error('Failed to submit:', error);
                                } finally {
                                    setIsSubmitting(false);
                                }
                            }}
                            style={[
                                styles.submitBtn,
                                isSubmitting && styles.submitBtnLoading,
                                submitSuccess && styles.submitBtnSuccess
                            ]}
                            disabled={isSubmitting}
                        >
                            <Feather name={submitSuccess ? "check-circle" : "send"} size={20} color="white" style={{ marginRight: 8 }} />
                            <Text style={styles.submitText}>
                                {isSubmitting ? 'SENDING...' : submitSuccess ? 'SUBMITTED' : 'Okay'}
                            </Text>
                        </Pressable>

                        <View style={{ height: 40 }} />
                    </ScrollView>
                </KeyboardAvoidingView>

                {/* Modal Logic preserved exactly as before but with updated image handling if needed */}
                <Modal visible={!!modalRow} transparent animationType="fade" onRequestClose={() => { setModalRow(null); setModalIndex(null); }}>
                    <KeyboardAvoidingView
                        style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.6)' }}
                        behavior={'padding'}
                        keyboardVerticalOffset={0}
                    >
                        <ScrollView
                            contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', paddingVertical: 20 }}
                            keyboardShouldPersistTaps="handled"
                            scrollEnabled={true}
                            nestedScrollEnabled={true}
                        >
                            <View style={[styles.modalCard, isKeyboardVisible && { marginVertical: 20 }]}>
                                <View style={[styles.modalHeader, { justifyContent: 'center', paddingBottom: 10 }]}>
                                    <Text style={[styles.modalTitle, { fontSize: 28, textAlign: 'center', flex: 1 }]}>{rows[currentSkuIndex]?.name}</Text>
                                    <Pressable onPress={() => { setModalRow(null); setModalIndex(null); }} style={{ position: 'absolute', right: 0, top: 0 }}>
                                        <Feather name="x" size={28} color="#64748b" />
                                    </Pressable>
                                </View>

                                {['M BUN', 'SLICE', "D'nt Worry", 'FINGER', 'TOAST', 'C.ROLL'].includes(rows[currentSkuIndex]?.name) ? (
                                    <View style={{ flex: 1, backgroundColor: 'white', width: '100%' }}>
                                        <View style={{ flex: 1 }}>
                                            <ScrollView
                                                contentContainerStyle={{ flexGrow: 1, padding: 16 }}
                                                keyboardShouldPersistTaps="handled"
                                                scrollEnabled={true}
                                                nestedScrollEnabled={true}
                                                showsVerticalScrollIndicator={false}
                                            >
                                                <View style={styles.modalInputs}>
                                                    <View style={styles.modalInputGroup}>
                                                        <Text style={styles.modalLabel}>SKU</Text>
                                                        <TextInput
                                                            value={String(rows[currentSkuIndex]?.sku || 0)}
                                                            onChangeText={(t) => handleChange(currentSkuIndex, 'sku', t)}
                                                            keyboardType="numeric"
                                                            style={[styles.modalInput, { backgroundColor: '#f1f5f9' }]}
                                                            autoFocus
                                                        />
                                                    </View>
                                                    <View style={styles.modalInputGroup}>
                                                        <Text style={[styles.modalLabel, { color: '#dc2626' }]}>MR</Text>
                                                        <TextInput
                                                            value={String(rows[currentSkuIndex]?.mr || 0)}
                                                            onChangeText={(t) => handleChange(currentSkuIndex, 'mr', t)}
                                                            keyboardType="numeric"
                                                            style={[styles.modalInput, { borderColor: '#fecaca', color: '#dc2626', backgroundColor: '#fef2f2' }]}
                                                        />
                                                    </View>
                                                    <View style={styles.modalInputGroup}>
                                                        <Text style={styles.modalLabel}>FR</Text>
                                                        <TextInput
                                                            value={String(rows[currentSkuIndex]?.fr || 0)}
                                                            onChangeText={(t) => handleChange(currentSkuIndex, 'fr', t)}
                                                            keyboardType="numeric"
                                                            style={[styles.modalInput, { backgroundColor: '#f8fafc' }]}
                                                        />
                                                    </View>
                                                    <View style={styles.modalInputGroup}>
                                                        <Text style={[styles.modalLabel, { color: '#0891b2' }]}>SALE</Text>
                                                        <TextInput
                                                            value={String(rows[currentSkuIndex]?.sale || 0)}
                                                            editable={false}
                                                            style={[styles.modalInput, { backgroundColor: '#f0f9ff', color: '#0891b2', borderColor: '#bae6fd' }]}
                                                        />
                                                    </View>
                                                    <View style={styles.modalInputGroup}>
                                                        <Text style={[styles.modalLabel, { color: '#059669' }]}>AMT</Text>
                                                        <TextInput
                                                            value={String(rows[currentSkuIndex]?.amount || 0)}
                                                            editable={false}
                                                            style={[styles.modalInput, { backgroundColor: '#f0fdf4', color: '#059669', borderColor: '#bbf7d0' }]}
                                                        />
                                                    </View>
                                                    <View style={styles.modalInputGroup}>
                                                        <Text style={styles.modalLabel}>ORDER</Text>
                                                        <TextInput
                                                            value={rows[currentSkuIndex]?.order || ''}
                                                            onChangeText={(t) => handleChange(currentSkuIndex, 'order', t)}
                                                            keyboardType="numeric"
                                                            style={[styles.modalInput, { borderColor: '#fcd34d', color: '#d97706', backgroundColor: '#fffbeb' }]}
                                                        />
                                                    </View>
                                                </View>
                                            </ScrollView>

                                            <View style={[styles.modalFooter, { backgroundColor: 'transparent', borderTopWidth: 0 }]}>
                                                <Pressable onPress={goToPrevious} style={styles.modalNavBtn}>
                                                    <Feather name="chevron-left" size={24} color="black" />
                                                </Pressable>
                                                <Text style={[styles.modalCounter, { color: '#000', backgroundColor: '#f1f5f9', paddingHorizontal: 8, borderRadius: 4 }]}>
                                                    {currentSkuIndex + 1} / {rows.length}
                                                </Text>
                                                <Pressable onPress={goToNext} style={styles.modalNavBtn}>
                                                    <Feather name="chevron-right" size={24} color="black" />
                                                </Pressable>
                                            </View>
                                        </View>
                                    </View>
                                ) : (
                                    <ImageBackground
                                        source={customBg ? { uri: customBg } : getSkuImage(rows[currentSkuIndex]?.name)}
                                        resizeMode="cover"
                                        style={{ flex: 1, width: '100%' }}
                                    >
                                        <View style={{ flex: 1 }}>
                                            <ScrollView
                                                contentContainerStyle={{ flexGrow: 1, padding: 16 }}
                                                keyboardShouldPersistTaps="handled"
                                                scrollEnabled={true}
                                                nestedScrollEnabled={true}
                                                showsVerticalScrollIndicator={false}
                                            >
                                                <View style={styles.modalInputs}>
                                                    <View style={styles.modalInputGroup}>
                                                        <Text style={styles.modalLabel}>SKU</Text>
                                                        <TextInput
                                                            value={String(rows[currentSkuIndex]?.sku || 0)}
                                                            onChangeText={(t) => handleChange(currentSkuIndex, 'sku', t)}
                                                            keyboardType="numeric"
                                                            style={[styles.modalInput, { backgroundColor: '#f1f5f9' }]}
                                                            autoFocus
                                                        />
                                                    </View>
                                                    <View style={styles.modalInputGroup}>
                                                        <Text style={[styles.modalLabel, { color: '#dc2626' }]}>MR</Text>
                                                        <TextInput
                                                            value={String(rows[currentSkuIndex]?.mr || 0)}
                                                            onChangeText={(t) => handleChange(currentSkuIndex, 'mr', t)}
                                                            keyboardType="numeric"
                                                            style={[styles.modalInput, { borderColor: '#fecaca', color: '#dc2626', backgroundColor: '#fef2f2' }]}
                                                        />
                                                    </View>
                                                    <View style={styles.modalInputGroup}>
                                                        <Text style={styles.modalLabel}>FR</Text>
                                                        <TextInput
                                                            value={String(rows[currentSkuIndex]?.fr || 0)}
                                                            onChangeText={(t) => handleChange(currentSkuIndex, 'fr', t)}
                                                            keyboardType="numeric"
                                                            style={[styles.modalInput, { backgroundColor: '#f8fafc' }]}
                                                        />
                                                    </View>
                                                    <View style={styles.modalInputGroup}>
                                                        <Text style={[styles.modalLabel, { color: '#0891b2' }]}>SALE</Text>
                                                        <TextInput
                                                            value={String(rows[currentSkuIndex]?.sale || 0)}
                                                            editable={false}
                                                            style={[styles.modalInput, { backgroundColor: '#f0f9ff', color: '#0891b2', borderColor: '#bae6fd' }]}
                                                        />
                                                    </View>
                                                    <View style={styles.modalInputGroup}>
                                                        <Text style={[styles.modalLabel, { color: '#059669' }]}>AMT</Text>
                                                        <TextInput
                                                            value={String(rows[currentSkuIndex]?.amount || 0)}
                                                            editable={false}
                                                            style={[styles.modalInput, { backgroundColor: '#f0fdf4', color: '#059669', borderColor: '#bbf7d0' }]}
                                                        />
                                                    </View>
                                                    <View style={styles.modalInputGroup}>
                                                        <Text style={styles.modalLabel}>ORDER</Text>
                                                        <TextInput
                                                            value={rows[currentSkuIndex]?.order || ''}
                                                            onChangeText={(t) => handleChange(currentSkuIndex, 'order', t)}
                                                            keyboardType="numeric"
                                                            style={[styles.modalInput, { borderColor: '#fcd34d', color: '#d97706', backgroundColor: '#fffbeb' }]}
                                                        />
                                                    </View>
                                                </View>
                                            </ScrollView>

                                            <View style={[styles.modalFooter, { backgroundColor: 'transparent', borderTopWidth: 0 }]}>
                                                <Pressable onPress={goToPrevious} style={styles.modalNavBtn}>
                                                    <Feather name="chevron-left" size={24} color="white" />
                                                </Pressable>
                                                <Text style={[styles.modalCounter, { color: '#000', backgroundColor: 'rgba(255,255,255,0.8)', paddingHorizontal: 8, borderRadius: 4 }]}>
                                                    {currentSkuIndex + 1} / {rows.length}
                                                </Text>
                                                <Pressable onPress={goToNext} style={styles.modalNavBtn}>
                                                    <Feather name="chevron-right" size={24} color="white" />
                                                </Pressable>
                                            </View>
                                        </View>
                                    </ImageBackground>
                                )}
                            </View>
                        </ScrollView>
                    </KeyboardAvoidingView>
                </Modal>
            </LinearGradient>
        </SafeAreaView >
    );
}

const styles = StyleSheet.create({
    container: { flex: 1 },
    background: { flex: 1 },
    headerDashboard: {
        paddingTop: Platform.OS === 'android' ? 40 : 10, // Adjust for status bar
        paddingHorizontal: 20,
        paddingBottom: 20,
    },
    headerRow: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        marginBottom: 16,
    },
    welcomeText: {
        fontSize: 24,
        fontWeight: 'bold',
        color: 'white',
        fontFamily: 'PlusJakartaSans_700Bold',
    },
    locationText: {
        fontSize: 14,
        color: 'rgba(255,255,255,0.8)',
        fontFamily: 'PlusJakartaSans_500Medium',
    },
    logoutBtn: {
        padding: 10,
        backgroundColor: 'rgba(255,255,255,0.2)',
        borderRadius: 12,
    },
    dateControlRow: {
        flexDirection: 'row',
        gap: 12,
    },
    dateBadge: {
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: 'white',
        paddingHorizontal: 12,
        paddingVertical: 8,
        borderRadius: 20,
        gap: 8,
    },
    dateText: {
        fontSize: 14,
        fontWeight: '600',
        color: '#0f172a',
        fontFamily: 'PlusJakartaSans_600SemiBold',
    },
    dayBadge: {
        paddingHorizontal: 12,
        paddingVertical: 8,
        backgroundColor: 'rgba(255,255,255,0.2)',
        borderRadius: 20,
    },
    dayText: {
        color: 'white',
        fontWeight: '600',
        fontFamily: 'PlusJakartaSans_600SemiBold',
    },
    keyboardAvoidingView: {
        flex: 1,
        backgroundColor: '#f8fafc',
        borderTopLeftRadius: 30,
        borderTopRightRadius: 30,
        overflow: 'hidden',
    },
    mainScrollView: {
        flex: 1,
    },
    scrollContent: {
        paddingVertical: 24,
    },
    gridContainer: {
        marginBottom: 24,
        paddingLeft: 20, // Add padding to align with design
    },
    rowsContainer: {
        backgroundColor: 'white',
        borderBottomLeftRadius: 12,
        borderBottomRightRadius: 12,
        borderWidth: 1,
        borderColor: '#e2e8f0',
        borderTopWidth: 0,
        minWidth: 500, // Ensure minimum width
    },
    totalsRow: {
        flexDirection: 'row',
        alignItems: 'center',
        height: 48,
        backgroundColor: '#f1f5f9',
        borderTopWidth: 2,
        borderColor: '#cbd5e1',
    },
    totalsLabel: {
        width: 150, // width of First + Second col roughly (90 + 60)
        paddingHorizontal: 8,
        fontWeight: '700',
        fontSize: 14,
        color: '#334155',
        textAlign: 'right',
    },
    totalsValue: {
        width: 60, // Match column widths
        textAlign: 'right',
        paddingHorizontal: 8,
        fontWeight: '700',
        fontSize: 13,
        color: '#334155',
    },
    divider: { height: 16, backgroundColor: '#f8fafc', borderBottomWidth: 1, borderTopWidth: 1, borderColor: '#e2e8f0' },
    extraHeader: {
        padding: 8,
        backgroundColor: '#e0f2fe',
        alignItems: 'center',
    },
    extraHeaderText: {
        color: '#0284c7',
        fontWeight: '700',
        textTransform: 'uppercase',
        fontSize: 12,
    },
    grandTotalRow: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'flex-end',
        padding: 16,
        backgroundColor: '#ecfdf5',
        borderTopWidth: 1,
        borderColor: '#10b981',
    },
    grandTotalLabel: {
        fontSize: 16,
        fontWeight: '700',
        color: '#059669',
        marginRight: 16,
    },
    grandTotalValue: {
        fontSize: 20,
        fontWeight: '800',
        color: '#059669',
    },
    paymentCard: {
        marginHorizontal: 20,
        backgroundColor: 'white',
        borderRadius: 24,
        padding: 20,
        shadowColor: '#64748b',
        shadowOpacity: 0.1,
        shadowRadius: 10,
        shadowOffset: { width: 0, height: 4 },
        elevation: 4,
        marginBottom: 24,
    },
    paymentHeader: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
        marginBottom: 20,
        paddingBottom: 16,
        borderBottomWidth: 1,
        borderColor: '#f1f5f9',
    },
    paymentTitle: {
        fontSize: 18,
        fontWeight: '700',
        color: '#334155',
        fontFamily: 'PlusJakartaSans_700Bold',
    },
    paymentGrid: {
        flexDirection: 'row',
        gap: 16,
    },
    paymentCol: {
        flex: 1,
        gap: 16,
    },
    paymentDivider: {
        width: 1,
        backgroundColor: '#e2e8f0',
    },
    paymentGroup: {
        gap: 6,
    },
    paymentLabel: {
        fontSize: 12,
        fontWeight: '600',
        color: '#64748b',
        textTransform: 'uppercase',
    },
    paymentValueBox: {
        padding: 12,
        borderRadius: 12,
        borderWidth: 1,
        alignItems: 'flex-end',
    },
    paymentValueText: {
        fontSize: 16,
        fontWeight: '700',
        fontFamily: 'PlusJakartaSans_700Bold',
    },
    paymentInput: {
        padding: 12,
        borderRadius: 12,
        borderWidth: 1,
        borderColor: '#e2e8f0',
        fontSize: 16,
        fontWeight: '700',
        textAlign: 'right',
        fontFamily: 'PlusJakartaSans_700Bold',
    },
    submitBtn: {
        alignSelf: 'center',
        paddingHorizontal: 40,
        backgroundColor: '#2563eb',
        paddingVertical: 12,
        borderRadius: 30,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        shadowColor: '#2563eb',
        shadowOpacity: 0.4,
        shadowRadius: 10,
        shadowOffset: { width: 0, height: 4 },
        elevation: 8,
    },
    submitBtnLoading: {
        backgroundColor: '#93c5fd',
        shadowOpacity: 0.1,
    },
    submitBtnSuccess: {
        backgroundColor: '#10b981',
        shadowColor: '#10b981',
    },
    submitText: {
        color: 'white',
        fontSize: 16,
        fontWeight: '700',
        fontFamily: 'PlusJakartaSans_700Bold',
        letterSpacing: 0.5,
    },
    // Modal Styles
    modalCard: {
        backgroundColor: 'white',
        borderRadius: 24,
        overflow: 'hidden',
    },
    modalHeader: {
        padding: 16,
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        borderBottomWidth: 1,
        borderColor: '#f1f5f9',
    },
    modalTitle: { fontSize: 20, fontWeight: '700', color: '#0f172a' },
    modalBody: { padding: 20, flex: 1 },
    modalImageContainer: { marginBottom: 20, alignItems: 'center' },
    modalInputs: { gap: 16 },
    modalInputGroup: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
    modalLabel: { fontSize: 18, fontWeight: '600', color: '#64748b' },
    modalInput: {
        borderWidth: 1,
        borderColor: '#cbd5e1',
        borderRadius: 12,
        width: 120,
        height: 50,
        fontSize: 20,
        textAlign: 'center',
        fontWeight: '700',
        color: '#0f172a',
    },
    modalFooter: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        marginTop: 30,
    },
    modalNavBtn: {
        backgroundColor: '#3b82f6',
        width: 50,
        height: 50,
        borderRadius: 25,
        alignItems: 'center',
        justifyContent: 'center',
    },
    modalCounter: {
        fontSize: 16,
        fontWeight: '600',
        color: '#64748b',
    },
});
