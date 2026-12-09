/**
 * Point d'entrée de SimuCircuit.
 */
import './style.css';
import './mise-en-page.css';
import { Application } from './ui/application';

const app = new Application();
// Accès depuis la console du navigateur pour le débogage (window.simucircuit)
(window as unknown as { simucircuit: Application }).simucircuit = app;
