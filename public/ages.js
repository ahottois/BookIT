/* Les tranches d'âge de BookIt : une seule liste, partagée par le navigateur et le serveur.
   - words  : nombre de mots conseillé par page (une page imprimée en contient environ 90 au maximum) ;
   - public : 'enfant', 'ado' ou 'adulte', pour adapter les conseils et les consignes données à l'IA. */
(function (root) {
  'use strict';
  const AGES = [
    { label: '2 à 4 ans', words: 25, public: 'enfant' },
    { label: '4 à 6 ans', words: 45, public: 'enfant' },
    { label: '6 à 8 ans', words: 70, public: 'enfant' },
    { label: '8 à 10 ans', words: 80, public: 'enfant' },
    { label: '10 à 12 ans', words: 90, public: 'enfant' },
    { label: '12 à 15 ans', words: 90, public: 'ado' },
    { label: '15 à 18 ans', words: 90, public: 'ado' },
    { label: '18 à 99 ans', words: 90, public: 'adulte' },
  ];
  // Âge non précisé (ou inconnu) : on reste sur un album pour enfants.
  const ageInfo = (label) => AGES.find((a) => a.label === label) || { label: '', words: 60, public: 'enfant' };
  const api = { AGES, ageInfo };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.BookAges = api;
})(this);
