import React, { useState } from 'react';
import { View, Text, Modal, TouchableOpacity, FlatList, StyleSheet, Pressable } from 'react-native';
import { VALID_LOCATIONS } from '../../repositories/locations';
import { Ionicons } from '@expo/vector-icons';

type Props = {
    value: string;
    onChange: (location: string) => void;
    placeholder?: string;
    label?: string;
};

export function LocationPicker({ value, onChange, placeholder = "Select Location", label = "Location" }: Props) {
    const [visible, setVisible] = useState(false);

    return (
        <View style={styles.container}>
            {label && <Text style={styles.label}>{label}</Text>}
            <TouchableOpacity onPress={() => setVisible(true)} style={styles.pickerButton}>
                <View style={styles.row}>
                    <Ionicons name="location-outline" size={20} color="#64748b" style={styles.icon} />
                    <Text style={[styles.text, !value && styles.placeholder]}>
                        {value || placeholder}
                    </Text>
                </View>
                <Ionicons name="chevron-down" size={20} color="#64748b" />
            </TouchableOpacity>

            <Modal visible={visible} transparent animationType="fade" onRequestClose={() => setVisible(false)}>
                <Pressable style={styles.overlay} onPress={() => setVisible(false)}>
                    <View style={styles.modalContent}>
                        <View style={styles.header}>
                            <Text style={styles.headerTitle}>Select Location</Text>
                            <TouchableOpacity onPress={() => setVisible(false)} style={styles.closeButton}>
                                <Ionicons name="close" size={24} color="#334155" />
                            </TouchableOpacity>
                        </View>
                        <FlatList
                            data={VALID_LOCATIONS}
                            keyExtractor={(item) => item}
                            renderItem={({ item }) => (
                                <TouchableOpacity
                                    style={[styles.item, item === value && styles.selectedItem]}
                                    onPress={() => {
                                        onChange(item);
                                        setVisible(false);
                                    }}
                                >
                                    <Text style={[styles.itemText, item === value && styles.selectedItemText]}>
                                        {item}
                                    </Text>
                                    {item === value && (
                                        <Ionicons name="checkmark" size={20} color="#3b82f6" />
                                    )}
                                </TouchableOpacity>
                            )}
                        />
                    </View>
                </Pressable>
            </Modal>
        </View>
    );
}

const styles = StyleSheet.create({
    container: {
        marginBottom: 16,
    },
    label: {
        fontSize: 14,
        fontWeight: '600',
        color: '#334155',
        marginBottom: 8,
        marginLeft: 4,
    },
    pickerButton: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        backgroundColor: '#f8fafc',
        borderWidth: 1,
        borderColor: '#e2e8f0',
        borderRadius: 12,
        paddingHorizontal: 16,
        paddingVertical: 14,
    },
    row: {
        flexDirection: 'row',
        alignItems: 'center',
    },
    icon: {
        marginRight: 10,
    },
    text: {
        fontSize: 16,
        color: '#0f172a',
        fontFamily: 'PlusJakartaSans_400Regular',
    },
    placeholder: {
        color: '#94a3b8',
    },
    overlay: {
        flex: 1,
        backgroundColor: 'rgba(0,0,0,0.5)',
        justifyContent: 'center',
        padding: 24,
    },
    modalContent: {
        backgroundColor: 'white',
        borderRadius: 16,
        maxHeight: '70%',
        overflow: 'hidden',
    },
    header: {
        padding: 16,
        borderBottomWidth: 1,
        borderColor: '#f1f5f9',
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
    },
    headerTitle: {
        fontSize: 18,
        fontWeight: '600',
        color: '#0f172a',
    },
    closeButton: {
        padding: 4,
    },
    item: {
        padding: 16,
        borderBottomWidth: 1,
        borderColor: '#f8fafc',
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
    },
    selectedItem: {
        backgroundColor: '#eff6ff',
    },
    itemText: {
        fontSize: 16,
        color: '#334155',
    },
    selectedItemText: {
        color: '#3b82f6',
        fontWeight: '600',
    },
});
