export interface IncidenciaExtractor {
    registro: string;
    motivo: string;
}

export interface ResultadoExtractor {
    extractor: 'CV' | 'CAN' | 'CAT';
    entidadesInsertadas: number;
    localidadesInsertadas: number;
    provinciasInsertadas: number;
    modificaciones: IncidenciaExtractor[];
    rechazados: IncidenciaExtractor[];
    duplicados: IncidenciaExtractor[];
}
