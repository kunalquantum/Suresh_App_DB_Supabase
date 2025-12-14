import { memo } from 'react';
import { View, Text, TextInput, StyleSheet, TextInputProps } from 'react-native';
import { Feather } from '@expo/vector-icons';

type Props = TextInputProps & {
	label: string;
	icon?: keyof typeof Feather.glyphMap;
};

function LabeledInputBase({ label, icon, style, ...rest }: Props) {
	return (
		<View style={styles.container}>
			<Text style={styles.label} allowFontScaling={false}>{label}</Text>
			<View style={styles.inputContainer}>
				{icon && <Feather name={icon} size={20} color="#94a3b8" style={styles.icon} />}
				<TextInput
					{...rest}
					style={[styles.input, icon ? styles.inputWithIcon : undefined, style]}
					placeholderTextColor="#9ca3af"
					allowFontScaling={false}
				/>
			</View>
		</View>
	);
}

export const LabeledInput = memo(LabeledInputBase);

const styles = StyleSheet.create({
	container: { gap: 8 },
	label: {
		color: '#334155',
		fontSize: 14,
		fontFamily: 'PlusJakartaSans_600SemiBold',
		marginLeft: 4,
	},
	inputContainer: {
		position: 'relative',
		justifyContent: 'center',
	},
	icon: {
		position: 'absolute',
		left: 16,
		zIndex: 1,
	},
	input: {
		borderWidth: 1,
		borderColor: '#e2e8f0',
		backgroundColor: '#f8fafc',
		borderRadius: 16,
		paddingHorizontal: 16,
		height: 56,
		fontSize: 16,
		lineHeight: 20,
		color: '#0f172a',
		shadowColor: '#64748b',
		shadowOpacity: 0.04,
		shadowRadius: 8,
		shadowOffset: { width: 0, height: 4 },
		elevation: 2,
		fontFamily: 'PlusJakartaSans_400Regular',
	},
	inputWithIcon: {
		paddingLeft: 48,
	},
});


