import { memo } from 'react';
import { View, Text, StyleSheet } from 'react-native';

type Props = {
	columns: { key: string; title: string; width: number; align?: 'left' | 'center' | 'right'; color?: string; fontWeight?: 'normal' | 'bold' | '100' | '200' | '300' | '400' | '500' | '600' | '700' | '800' | '900'; backgroundColor?: string }[];
};

function GridHeaderBase({ columns }: Props) {
	return (
		<View style={styles.row}>
			{columns.map((c, index) => (
				<View key={c.key} style={[
					styles.cell,
					{ width: c.width },
					// Remove right border for the last cell
					index === columns.length - 1 && { borderRightWidth: 0 }
				]}>
					<Text style={[styles.title, { textAlign: c.align ?? 'left' }]} numberOfLines={1}>
						{c.title}
					</Text>
				</View>
			))}
		</View>
	);
}

export const GridHeader = memo(GridHeaderBase);

const styles = StyleSheet.create({
	row: {
		flexDirection: 'row',
		backgroundColor: '#f1f5f9', // Light slate background
		height: 48,
		borderTopLeftRadius: 12,
		borderTopRightRadius: 12,
		borderBottomWidth: 1,
		borderBottomColor: '#e2e8f0',
		alignItems: 'center',
	},
	cell: {
		justifyContent: 'center',
		paddingHorizontal: 8,

	},
	title: {
		fontWeight: '600',
		fontFamily: 'PlusJakartaSans_600SemiBold',
		fontSize: 12,
		color: '#64748b',
		textTransform: 'uppercase',
		letterSpacing: 0.5,
	},
});
