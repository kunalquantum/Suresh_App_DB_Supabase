import { useCallback, useEffect, useState } from 'react';

import {
	Todo,
	getTodos,
	createTodo,
	setTodoDone,
	deleteTodo,
} from '../repositories/todos';

export function useTodos() {

	const [items, setItems] = useState<Todo[]>([]);
	const [loading, setLoading] = useState<boolean>(false);

	const refresh = useCallback(async () => {
		setLoading(true);
		try {
			const rows = await getTodos();
			setItems(rows);
		} finally {
			setLoading(false);
		}
	}, []);

	useEffect(() => {
		void refresh();
	}, [refresh]);

	const add = useCallback(
		async (title: string) => {
			if (!title.trim()) return;
			await createTodo(title.trim());
			await refresh();
		},
		[refresh]
	);

	const toggle = useCallback(
		async (id: number, current: boolean) => {
			await setTodoDone(id, !current);
			await refresh();
		},
		[refresh]
	);

	const remove = useCallback(
		async (id: number) => {
			await deleteTodo(id);
			await refresh();
		},
		[refresh]
	);

	return { items, loading, refresh, add, toggle, remove };
}


