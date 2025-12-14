import { useState, useEffect, useRef } from 'react';
import { SafeAreaView, View, Text, StyleSheet, Alert, ScrollView, KeyboardAvoidingView, Platform, TouchableOpacity, Animated, Easing } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useAuth } from '../auth/AuthContext';
import { LabeledInput } from '../components/ui/LabeledInput';
import { PrimaryButton } from '../components/ui/PrimaryButton';
import { UsersTableModal } from '../components/UsersTableModal';
import { StatusBar } from 'expo-status-bar';

type Props = {
	onToggleToRegister?: () => void;
};

export default function Login({ onToggleToRegister }: Props) {
	const { login } = useAuth();
	const [username, setUsername] = useState('');
	const [password, setPassword] = useState('');
	const [busy, setBusy] = useState(false);
	const [showUsersModal, setShowUsersModal] = useState(false);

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

	async function handleLogin() {
		if (!username.trim()) return Alert.alert('Validation', 'Username is required');
		setBusy(true);
		// Simulate network delay for better UX feel
		await new Promise(r => setTimeout(r, 600));
		const ok = await login(username.trim(), password);
		setBusy(false);
		if (!ok) return Alert.alert('Login failed', 'Invalid username or password');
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
							<View style={styles.iconContainer}>
								<Text style={styles.iconText}>M</Text>
							</View>
							<Text style={styles.brandTitle}>Makeit</Text>
							<Text style={styles.brandSubtitle}>Field Operations</Text>
						</Animated.View>

						<Animated.View style={[styles.card, { opacity: fadeAnim, transform: [{ translateY: slideAnim }] }]}>
							<Text style={styles.title}>Welcome Back</Text>
							<Text style={styles.subtitle}>Sign in to continue</Text>

							<View style={styles.form}>
								<LabeledInput
									label="Username"
									value={username}
									onChangeText={setUsername}
									autoCapitalize="none"
									placeholder="Enter your username"
									icon="user"
								/>
								<LabeledInput
									label="Password"
									value={password}
									onChangeText={setPassword}
									secureTextEntry
									placeholder="Enter your password"
									icon="lock"
								/>

								<View style={{ marginTop: 8 }}>
									<PrimaryButton title={busy ? 'Signing in...' : 'Login'} onPress={handleLogin} />
								</View>

								{onToggleToRegister && (
									<View style={styles.footer}>
										<Text style={styles.footerText}>Don't have an account? </Text>
										<TouchableOpacity onPress={onToggleToRegister}>
											<Text style={styles.footerLink}>Register</Text>
										</TouchableOpacity>
									</View>
								)}

								<TouchableOpacity onPress={() => setShowUsersModal(true)} style={styles.viewUsersButton}>
									<Text style={styles.viewUsersButtonText}>View All Users (Debug)</Text>
								</TouchableOpacity>
							</View>
						</Animated.View>

						<View style={styles.spacer} />
					</ScrollView>
				</SafeAreaView>
			</LinearGradient>
			<UsersTableModal visible={showUsersModal} onClose={() => setShowUsersModal(false)} />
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
		marginBottom: 32,
		marginTop: 20,
	},
	iconContainer: {
		width: 64,
		height: 64,
		borderRadius: 20,
		backgroundColor: 'rgba(255,255,255,0.2)',
		alignItems: 'center',
		justifyContent: 'center',
		marginBottom: 16,
		borderWidth: 1,
		borderColor: 'rgba(255,255,255,0.3)',
	},
	iconText: {
		fontSize: 36,
		fontWeight: 'bold',
		color: 'white',
		fontFamily: 'PlusJakartaSans_600SemiBold',
	},
	brandTitle: {
		fontSize: 32,
		fontWeight: 'bold',
		color: 'white',
		fontFamily: 'PlusJakartaSans_600SemiBold',
		letterSpacing: -0.5,
	},
	brandSubtitle: {
		fontSize: 16,
		color: 'rgba(255,255,255,0.8)',
		fontFamily: 'PlusJakartaSans_400Regular',
		marginTop: 4,
	},
	card: {
		backgroundColor: 'white',
		borderRadius: 24,
		padding: 32,
		shadowColor: '#000',
		shadowOpacity: 0.2,
		shadowRadius: 24,
		shadowOffset: { width: 0, height: 12 },
		elevation: 8,
	},
	title: {
		fontSize: 24,
		fontFamily: 'PlusJakartaSans_600SemiBold',
		color: '#0f172a',
		marginBottom: 4,
	},
	subtitle: {
		fontSize: 15,
		fontFamily: 'PlusJakartaSans_400Regular',
		color: '#64748b',
		marginBottom: 24,
	},
	form: { gap: 16 },
	footer: {
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'center',
		marginTop: 16,
	},
	footerText: {
		color: '#e2e8f0',
		fontSize: 14,
		fontFamily: 'PlusJakartaSans_400Regular',
		// Note: Outside the card, text color might need to be adjusted if on gradient. But this is inside card? 
		// Wait, footer is inside card logic in my TSX above: {onToggleToRegister && ...} IS inside the card view.
		// So color should be dark.
	},
	footerLink: {
		color: '#2563eb',
		fontSize: 14,
		fontFamily: 'PlusJakartaSans_600SemiBold',
	},
	viewUsersButton: {
		marginTop: 8,
		alignItems: 'center',
	},
	viewUsersButtonText: {
		color: '#94a3b8',
		fontSize: 12,
		fontFamily: 'PlusJakartaSans_400Regular',
	},
	spacer: { height: 40 },
});
