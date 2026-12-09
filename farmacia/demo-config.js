// Public portfolio demo: open sign-in, synthetic data only.
window.FARM_DEMO_SIN_LOGIN = true;
window.FARM_DEMO_RECLUTADOR = true;
window.FARM_DEMO_IMAGENES = {"MED001":"MED001_paracetamol-1-g-iv.svg","MED002":"MED002_cefazolina-2-g-iv.svg","MED003":"MED003_enoxaparina-40-mg-sc.svg","MED004":"MED004_salbutamol-nebulizado.svg","MED005":"MED005_bromuro-de-ipratropio.svg","MED006":"MED006_metilprednisolona-40-mg-iv.svg","MED007":"MED007_prednisona-10-mg.svg","MED008":"MED008_amoxicilina-ac-clavulanico-875-125.svg","MED009":"MED009_ceftriaxona-2-g-iv.svg","MED010":"MED010_cefixima-400-mg.svg","MED011":"MED011_meropenem-1-g-iv.svg","MED012":"MED012_azitromicina-500-mg.svg","MED013":"MED013_ibuprofeno-suspension-100-mg-5-ml.svg","MED014":"MED014_amoxicilina-suspension-250-mg-5-ml.svg","MED015":"MED015_metronidazol-500-mg-iv.svg","MED016":"MED016_cloxacilina-500-mg.svg","MED017":"MED017_gluconato-calcico-10.svg","MED018":"MED018_insulina-rapida.svg","MED019":"MED019_enalapril-5-mg.svg","MED020":"MED020_espironolactona-25-mg.svg","MED021":"MED021_metamizol-575-mg.svg","MED022":"MED022_azatioprina-50-mg.svg","MED023":"MED023_amoxicilina-ac-clavulanico-suspension.svg","MED024":"MED024_glucosa-50.svg","MED025":"MED025_omeprazol-40-mg-iv.svg","MED026":"MED026_infliximab-100-mg-iv.svg"};
// Some views pass null for an empty optional block (e.g. no as-needed medicines), which the browser
// would print as the word "null". In this demo only, empty values are simply skipped.
(function () {
  for (const P of [Element.prototype, Document.prototype, DocumentFragment.prototype]) {
    for (const k of ['replaceChildren', 'append', 'prepend']) {
      const orig = P[k];
      if (typeof orig !== "function") continue;
      P[k] = function (...nodos) { return orig.apply(this, nodos.filter((n) => n !== null && n !== undefined && n !== false)); };
    }
  }
})();
