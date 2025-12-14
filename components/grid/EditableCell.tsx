import { memo, useEffect, useRef, useState } from 'react';
import { Pressable, Text, TextInput, View, StyleSheet, Platform } from 'react-native';

type Props = {
	value: string | number;
	onChange?: (text: string) => void;
	width?: number;
	editable?: boolean;
	keyboard?: 'default' | 'numeric';
	align?: 'left' | 'center' | 'right';
	color?: string;
	fontWeight?: 'normal' | 'bold' | '100' | '200' | '300' | '400' | '500' | '600' | '700' | '800' | '900';
	backgroundColor?: string;
	onPress?: () => void;
	onEnterPress?: () => void;
	onFocus?: () => void;
	isNumeric?: boolean;
};

function EditableCellBase({ value, onChange, width = 100, editable = true, keyboard = 'default', align = 'left', color, fontWeight, backgroundColor, onPress, onEnterPress, onFocus, isNumeric }: Props) {
	const [isEditing, setIsEditing] = useState(false);
	const [text, setText] = useState(String(value ?? ''));
	const inputRef = useRef<TextInput>(null);

	useEffect(() => {
		setText(String(value ?? ''));
	}, [value]);

	// Immediate focus when editing starts
	useEffect(() => {
		if (isEditing && inputRef.current) {
			inputRef.current.focus();
		}
	}, [isEditing]);

	function commit() {
		setIsEditing(false);
		if (onChange) onChange(text);
	}

	function handleSubmitEditing() {
		commit();
		if (onEnterPress) {
			onEnterPress();
		}
	}

	// Direct edit on press for instant response
	function handlePress() {
		if (editable) {
			setIsEditing(true);
			if (onFocus) onFocus();
			// Force immediate focus
			setTimeout(() => {
				inputRef.current?.focus();
			}, 0);
		}
	}

	// Determine font family based on weight
	const fontFamily = fontWeight === 'bold' || fontWeight === '700' || fontWeight === '600'
		? 'PlusJakartaSans_600SemiBold'
		: 'PlusJakartaSans_400Regular';

	// Numeric alignment usually looks better on right
	const finalAlign = align || (keyboard === 'numeric' ? 'right' : 'left');

	return (
		<View style={[styles.cell, { width }, backgroundColor ? { backgroundColor } : null]}>
			{editable ? (
				isEditing ? (
					<TextInput
						ref={inputRef}
						value={text}
						onChangeText={setText}
						style={[
							styles.input,
							{ textAlign: finalAlign, fontFamily },
							color ? { color } : null,
							styles.inputEditing
						]}
						keyboardType={keyboard === 'numeric' ? 'numeric' : 'default'}
						onBlur={commit}
						onSubmitEditing={handleSubmitEditing}
						onFocus={onFocus}
						returnKeyType="next"
						autoFocus={true}
						selectTextOnFocus={true}
						blurOnSubmit={false}
					/>
				) : (
					<Pressable
						onPress={handlePress}
						style={styles.pressable}
						hitSlop={{ top: 0, bottom: 0, left: 0, right: 0 }}
					>
						<Text style={[
							styles.text,
							{ textAlign: finalAlign, fontFamily },
							color ? { color } : null,
						]} numberOfLines={1}>
							{String(value ?? '')}
						</Text>
					</Pressable>
				)
			) : (
				onPress ? (
					<Pressable
						onPress={onPress}
						style={styles.pressable}
					>
						<Text style={[
							styles.text,
							{ textAlign: finalAlign, fontFamily },
							color ? { color } : null,
							{ color: '#2563eb' } // Link color for pressable non-editable (like SKU name)
						]} numberOfLines={1}>
							{String(value ?? '')}
						</Text>
					</Pressable>
				) : (
					<View style={styles.pressable}>
						<Text style={[
							styles.text,
							{ textAlign: finalAlign, fontFamily },
							color ? { color } : null,
						]} numberOfLines={1}>
							{String(value ?? '')}
						</Text>
					</View>
				)
			)}
		</View>
	);
}

export const EditableCell = memo(EditableCellBase);

const styles = StyleSheet.create({
	cell: {
		justifyContent: 'center',
		paddingHorizontal: 8,
		height: 48, // Increased height for better touch target
		borderRightWidth: 0.5,
		borderRightColor: 'rgba(0,0,0,0.05)',
	},
	pressable: {
		flex: 1,
		justifyContent: 'center',
		width: '100%',
	},
	text: {
		fontSize: 14,
		color: '#334155',
		fontFamily: 'PlusJakartaSans_400Regular',
	},
	input: {
		fontSize: 14,
		padding: 0,
		margin: 0,
		height: '100%',
		color: '#0f172a',
	},
	inputEditing: {
		backgroundColor: '#f0f9ff', // Light blue background when editing
		marginHorizontal: -8,
		paddingHorizontal: 8,
		color: '#0284c7',
	},
});
