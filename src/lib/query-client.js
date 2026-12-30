import { MutationCache, QueryClient } from '@tanstack/react-query';
import { toast } from '@/components/ui/use-toast';

export const queryClientInstance = new QueryClient({
	// Nenhuma gravação pode falhar em silêncio: telas sem onError próprio avisam por aqui.
	mutationCache: new MutationCache({
		onError: (error, _variables, _context, mutation) => {
			if (mutation.options.onError) return;
			console.error('Falha ao gravar:', error);
			toast({
				variant: 'destructive',
				title: 'Não foi possível salvar',
				description: error?.message || 'Tente novamente.',
			});
		},
	}),
	defaultOptions: {
		queries: {
			refetchOnWindowFocus: false,
			retry: 1,
		},
	},
});
