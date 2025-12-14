import { supabase } from '../db/supabase';

export type Todo = {
	id: number;
	title: string;
	done: number; // 0 or 1
	created_at: number; // unix seconds
};

export async function getTodos(): Promise<Todo[]> {
	const { data, error } = await supabase
		.from('todos')
		.select('id, title, done, created_at')
		.order('id', { ascending: false });

	if (error) throw error;

	return data.map((t: any) => ({
		...t,
		created_at: new Date(t.created_at).getTime() / 1000 // Convert ISO to unix seconds if needed, or if schema uses int, just return
	}));
}

export async function createTodo(title: string): Promise<void> {
	const { error } = await supabase.from('todos').insert({ title });
	if (error) throw error;
}

export async function setTodoDone(
	id: number,
	done: boolean
): Promise<void> {
	const { error } = await supabase
		.from('todos')
		.update({ done: done ? 1 : 0 })
		.eq('id', id);
	if (error) throw error;
}

export async function deleteTodo(id: number): Promise<void> {
	const { error } = await supabase.from('todos').delete().eq('id', id);
	if (error) throw error;
}
