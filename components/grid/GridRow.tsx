import { memo } from 'react';
import { View, StyleSheet } from 'react-native';
import { EditableCell } from './EditableCell';

type Column = { key: string; title: string; width: number; align?: 'left' | 'center' | 'right'; editable?: boolean; keyboard?: 'default' | 'numeric'; color?: string; colorKey?: string; fontWeight?: 'normal' | 'bold' | '100' | '200' | '300' | '400' | '500' | '600' | '700' | '800' | '900'; backgroundColor?: string; backgroundColorKey?: string; fontWeightKey?: string; onPressKey?: string };

type Props = {
	columns: Column[];
	row: Record<string, any>;
	onChange: (key: string, value: string) => void;
	onCellChange?: (rowIndex: number, key: string, value: string) => void;
	rowIndex: number;
	isSelected?: boolean;
	onEnterPress?: (rowIndex: number, columnIndex: number) => void;
	onRowPress?: (rowIndex: number) => void;
};

function GridRowBase({ columns, row, onChange, onCellChange, onEnterPress, onRowPress, isSelected, rowIndex }: Props) {
	const handleEnterPress = (columnIndex: number) => {
		if (onEnterPress) {
			onEnterPress(rowIndex, columnIndex);
		}
	};

	const handleRowPress = () => {
		if (onRowPress) {
			onRowPress(rowIndex);
		}
	};

	// Zebra striping - alternate rows
	const isEven = rowIndex % 2 === 0;
	const backgroundColor = isSelected ? '#fef3c7' : (isEven ? '#ffffff' : '#f8fafc');

	return (
		<View style={[styles.row, { backgroundColor }]}>
			{columns.map((c, columnIndex) => {
				// Determine color: use colorKey if provided, otherwise use direct color
				let cellColor = c.colorKey ? row[c.colorKey] : c.color;
				let cellBackgroundColor = c.backgroundColorKey ? row[c.backgroundColorKey] : c.backgroundColor;
				let cellFontWeight = c.fontWeightKey ? row[c.fontWeightKey] : c.fontWeight;

				// Highlight modified rows (logic might need adjustment based on specific requirements, but for now specific cells logic remains)

				// Special handling for previousQua column - only show red for non-zero values
				if (c.key === 'previousQua') {
					const value = row[c.key];
					if (!value || value === 0 || value === '0' || value === '') {
						// Hide color and background for zero/empty values
						cellColor = undefined;
						cellBackgroundColor = undefined;
						cellFontWeight = undefined;
					}
				}

				return (
					<EditableCell
						key={c.key}
						value={row[c.key] ?? ''}
						width={c.width}
						editable={c.editable !== false}
						keyboard={c.keyboard}
						align={c.align}
						color={cellColor}
						fontWeight={cellFontWeight}
						backgroundColor={cellBackgroundColor}
						onPress={c.onPressKey ? (() => {
							if (onCellChange) {
								onCellChange(rowIndex, c.onPressKey!, '');
							} else {
								onChange(c.onPressKey!, '');
							}
						}) : handleRowPress}
						onChange={(text) => {
							if (onCellChange) {
								onCellChange(rowIndex, c.key, text);
							} else {
								onChange(c.key, text);
							}
						}}
						onEnterPress={() => handleEnterPress(columnIndex)}
						onFocus={() => handleRowPress()}
						isNumeric={c.keyboard === 'numeric'}
					/>
				);
			})}
		</View>
	);
}

export const GridRow = memo(GridRowBase);

const styles = StyleSheet.create({
	row: {
		flexDirection: 'row',
		height: 48,
		borderBottomWidth: 1,
		borderColor: '#f1f5f9',
	},
});
