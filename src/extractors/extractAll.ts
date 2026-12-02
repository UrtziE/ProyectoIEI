import mongoose from 'mongoose';
import connectDB from '../config/database';
import { extractCV } from './extractorCV';
import { extractCAN } from './extractorCAN';
import { extractCAT } from './extractorCat';

const run = async (): Promise<void> => {
    if (process.argv.includes('--help') || process.argv.includes('-h')) {
        console.log('Uso: npm run extract:all');
        console.log('Importa CV, CAN y CAT en ese orden (usando la API de wrappers).');
        console.log('Requisito: servidor arrancado (npm run dev o npm start).');
        return;
    }

    console.log('[ALL] Conectando a MongoDB...');
    await connectDB();

    const cvEntities = await extractCV();
    console.log(`[ALL] CV completado: ${cvEntities.entidadesInsertadas} entidades.`);

    const canSummary = await extractCAN({ clearDatabase: false });
    console.log(
        `[ALL] CAN completado: ${canSummary.entidadesInsertadas} entidades, ` +
        `${canSummary.rechazados.length} rechazados.`
    );

    const catSummary = await extractCAT();
    console.log(
        `[ALL] CAT completado: ${catSummary.entidadesInsertadas} entidades, ` +
        `${catSummary.rechazados.length} rechazados y ${catSummary.duplicados.length} duplicados.`
    );
};

if (require.main === module) {
    run()
        .catch((error: unknown) => {
            const message = error instanceof Error ? error.message : String(error);
            console.error(`[ALL] Error durante la importación: ${message}`);
            process.exitCode = 1;
        })
        .finally(async () => {
            if (mongoose.connection.readyState !== 0) await mongoose.disconnect();
        });
}
