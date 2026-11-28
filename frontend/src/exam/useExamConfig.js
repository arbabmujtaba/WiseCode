import { createContext, useContext } from 'react';

export const ExamConfigContext = createContext({});
export const useExamConfig = () => useContext(ExamConfigContext) || {};
