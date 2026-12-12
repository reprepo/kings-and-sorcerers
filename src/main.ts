import '@fontsource/im-fell-english/latin-400.css';
import './ui/style.css';
import { App } from './ui/app';

const host = document.getElementById('kartta');
const ui = document.getElementById('ui');
if (!host || !ui) throw new Error('index.html: #kartta tai #ui puuttuu');
new App(host, ui);
