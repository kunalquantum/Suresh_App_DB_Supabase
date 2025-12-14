import { useState, useEffect, useRef } from 'react';
import { SafeAreaView, View, Text, StyleSheet, Alert, TouchableOpacity, ScrollView, KeyboardAvoidingView, Platform, Animated, Easing } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { StatusBar } from 'expo-status-bar';
import { useAuth } from '../auth/AuthContext';
import { LabeledInput } from '../components/ui/LabeledInput';
import { PrimaryButton } from '../components/ui/PrimaryButton';
import { LocationPicker } from '../components/ui/LocationPicker';

type RoleOption = 'worker' | 'supervisor' | 'admin';

type Props = {
	onRegistered?: () => void;
	onToggleToLogin?: () => void;
};

export default function Register({ onRegistered, onToggleToLogin }: Props) {
	const { signup } = useAuth();
	const [username, setUsername] = useState('');
	const [password, setPassword] = useState('');
	const [confirm, setConfirm] = useState('');
	const [role, setRole] = useState<RoleOption>('worker');
	const [location, setLocation] = useState('');
	const [busy, setBusy] = useState(false);

	// Animation values
	const fadeAnim = useRef(new Animated.Value(0)).current;
	const slideAnim = useRef(new Animated.Value(50)).current;

	useEffect(() => {
		Animated.parallel([
			Animated.timing(fadeAnim, {
				toValue: 1,
				duration: 800,
				useNativeDriver: true,
				easing: Easing.out(Easing.cubic),
			}),
			Animated.timing(slideAnim, {
				toValue: 0,
				duration: 800,
				useNativeDriver: true,
				easing: Easing.out(Easing.cubic),
			}),
		]).start();
	}, []);

	async function handleRegister() {
		if (!username.trim()) return Alert.alert('Validation', 'Username is required');
		if (password !== confirm) return Alert.alert('Validation', 'Passwords do not match');
		setBusy(true);
		// Simulate network delay
		await new Promise(r => setTimeout(r, 600));
		const res = await signup({ username: username.trim(), password, role, location: role === 'worker' ? location : undefined });
		setBusy(false);
		if (!res.ok) return Alert.alert('Signup failed', res.error ?? '');
		// Auto-redirect to Login
		Alert.alert('Success', 'Account created successfully', [
			{ text: 'OK', onPress: () => onRegistered?.() }
		]);
	}

	return (
		<KeyboardAvoidingView
			style={{ flex: 1 }}
			behavior={Platform.OS === 'ios' ? 'padding' : undefined}
		>
			<StatusBar style="light" />
			<LinearGradient colors={["#4f46e5", "#3b82f6", "#0ea5e9"]} style={styles.background}>
				<SafeAreaView style={styles.container}>
					<ScrollView
						contentContainerStyle={styles.scrollContent}
						keyboardShouldPersistTaps="handled"
						showsVerticalScrollIndicator={false}
					>
						<Animated.View style={[styles.header, { opacity: fadeAnim, transform: [{ translateY: slideAnim }] }]}>
							<Text style={styles.headerTitle}>Create Account</Text>
							<Text style={styles.headerSubtitle}>Join our team</Text>
						</Animated.View>

						<Animated.View style={[styles.card, { opacity: fadeAnim, transform: [{ translateY: slideAnim }] }]}>
							<View style={styles.form}>
								<LabeledInput
									label="Username"
									value={username}
									onChangeText={setUsername}
									autoCapitalize="none"
									placeholder="Choose a username"
									icon="user"
								/>
								<LabeledInput
									label="Password"
									value={password}
									onChangeText={setPassword}
									secureTextEntry
									placeholder="Create a password"
									icon="lock"
								/>
								<LabeledInput
									label="Confirm Password"
									value={confirm}
									onChangeText={setConfirm}
									secureTextEntry
									placeholder="Repeat password"
									icon="check-circle"
								/>

								<View style={styles.roleContainer}>
									<Text style={styles.roleLabel}>Select Role</Text>
									<View style={styles.roleRow}>
										{(['worker', 'supervisor', 'admin'] as RoleOption[]).map((r) => (
											<TouchableOpacity
												key={r}
												onPress={() => setRole(r)}
												style={[
													styles.rolePill,
													role === r && styles.rolePillActive
												]}
											>
												<Text style={[
													styles.roleText,
													role === r && styles.roleTextActive
												]}>
													{r.charAt(0).toUpperCase() + r.slice(1)}
												</Text>
											</TouchableOpacity>
										))}
									</View>
								</View>

								{role === 'worker' && (
									<View style={styles.locationContainer}>
										<LocationPicker
											label="Location"
											value={location}
											onChange={setLocation}
											placeholder="Select Location"
										/>
									</View>
								)}

								<View style={{ marginTop: 8 }}>
									<PrimaryButton title={busy ? 'Creating Account...' : 'Sign Up'} onPress={handleRegister} />
								</View>

								{onToggleToLogin && (
									<View style={styles.footer}>
										<Text style={styles.footerText}>Already have an account? </Text>
										<TouchableOpacity onPress={onToggleToLogin}>
											<Text style={styles.footerLink}>Login</Text>
										</TouchableOpacity>
									</View>
								)}
							</View>
						</Animated.View>
						<View style={styles.spacer} />
					</ScrollView>
				</SafeAreaView>
			</LinearGradient>
		</KeyboardAvoidingView>
	);
}

const styles = StyleSheet.create({
	background: { flex: 1 },
	container: { flex: 1 },
	scrollContent: {
		flexGrow: 1,
		padding: 24,
		justifyContent: 'center',
	},
	header: {
		alignItems: 'center',
		marginBottom: 24,
		marginTop: 10,
	},
	headerTitle: {
		fontSize: 32,
		fontWeight: 'bold',
		color: 'white',
		fontFamily: 'PlusJakartaSans_600SemiBold',
	},
	headerSubtitle: {
		fontSize: 16,
		color: 'rgba(255,255,255,0.8)',
		fontFamily: 'PlusJakartaSans_400Regular',
		marginTop: 4,
	},
	card: {
		backgroundColor: 'white',
		borderRadius: 24,
		padding: 24,
		shadowColor: '#000',
		shadowOpacity: 0.2,
		shadowRadius: 24,
		shadowOffset: { width: 0, height: 12 },
		elevation: 8,
	},
	form: { gap: 16 },
	roleContainer: {
		gap: 8,
	},
	roleLabel: {
		fontSize: 14,
		fontFamily: 'PlusJakartaSans_600SemiBold',
		color: '#334155',
		marginLeft: 4,
	},
	roleRow: {
		flexDirection: 'row',
		gap: 8,
	},
	rolePill: {
		flex: 1,
		paddingVertical: 10,
		borderRadius: 12,
		backgroundColor: '#f1f5f9',
		alignItems: 'center',
		borderWidth: 1,
		borderColor: '#e2e8f0',
	},
	rolePillActive: {
		backgroundColor: '#eff6ff',
		borderColor: '#3b82f6',
	},
	roleText: {
		color: '#64748b',
		fontFamily: 'PlusJakartaSans_600SemiBold',
		fontSize: 13,
	},
	roleTextActive: {
		color: '#2563eb',
	},
	locationContainer: {
		marginTop: -4,
	},
	footer: {
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'center',
		marginTop: 8,
	},
	footerText: {
		color: '#64748b',
		fontSize: 14,
		fontFamily: 'PlusJakartaSans_400Regular',
	},
	footerLink: {
		color: '#2563eb',
		fontSize: 14,
		fontFamily: 'PlusJakartaSans_600SemiBold',
	},
	spacer: { height: 40 },
});
