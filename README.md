![EsupPay](https://github.com/EsupPortail/esup-pay/raw/master/src/main/webapp/images/credit-card.png)

Application de dématérialisation de paiements en ligne.
============================

Cette application permet aux personnels d'un établissement de créer des formulaires de paiement en lignes.

Ces formulaires sont à destination de tout internaute, et peuvent être utilisés dans le cadre de règlement d'inscriptions à des colloques, de réglement de factures, de formulaires de dons, etc. 

Cette application utilise Paybox - http://www1.paybox.com - pour réaliser effectivement le paiement.

__Paybox est un service de paiement en ligne (commercial) permettant de se décharger de la procédure de paiement en ligne via cartes bancaires, e-carte bleues, comptes paypal et autres.__

Cette application utilise CAS+LDAP pour autoriser uniquement certains membres de l'établissement à créer des formulaires de paiement en ligne.

## Prérequis

* un CAS
* un LDAP avec un groupe regroupant les administrateurs de l'application esup-pay qui pourront créer des évènements esup-pay - ce groupe peut-être un posixGroup ou un groupOfNames
* un compte Paybox - esup-pay utilise l'intégration paybox version hmac (sans module cgi) - il faut donc un compte paybox avec un hmac de configuré. 
* une base de données PostgreSQL
* JDK 17
* Tomcat 10

Précisions supplémentaires : 
* esup-pay est complètement indépendant de l'ENT esup-uportal
* esup-pay peut être intégré à sciencesconf.org (https://www.sciencesconf.org)

## Configurations 

Logs : 
* src/main/resources/log4j.properties

Base de données : 
* src/main/resources/META-INF/spring/database.properties pour paramètres de connexion
* src/main/resources/META-INF/persistence.xml pour passage de create à update après premier lancement (création + initialisation de la base de données)

Mails : 
* src/main/resources/META-INF/spring/email.properties

Logo, Titre, CAS, LDAP, Paybox :
* src/main/resources/META-INF/spring/esup-pay.properties

Pour des configurations avancées, il est également possible de modifier les fichiers xml Spring tels que par exemple src/main/resources/META-INF/spring/applicationContextPaybox.xml (pour définir plusieurs comptes paybox par exemple).


### Export CSV en ligne

Dans la liste des paiements d’un événement, chaque usager autorisé à consulter les paiements peut ouvrir **Export CSV en ligne** et générer son jeton personnel. L’écran affiche l’URL et la valeur de l’en-tête `Authorization` à configurer dans le connecteur. L’URL est construite à partir de la valeur publique HTTPS de `esup-pay.url`.

Le connecteur appelle l’URL par GET avec l’en-tête `Authorization: Bearer <jeton>`. La réponse contient les paiements réussis de l’événement en CSV UTF-8 séparé par des points-virgules. Importez la colonne `ID transaction` comme du texte pour conserver les identifiants tels quels. Un jeton manquant, invalide ou expiré donne une réponse HTTP 401.

Chaque usager dispose d’un jeton par événement, valable 90 jours. Il est affiché à sa création et son titulaire peut le remplacer ou le révoquer depuis le même écran sans affecter les autres usagers. Sur un poste partagé, utiliser des profils de navigateur distincts ou laisser l’enregistrement du jeton désactivé. Le proxy doit transmettre l’en-tête `Authorization` jusqu’à esup-pay et laisser la route `/api/payment-exports/*/payments.csv` atteindre l’application sans imposer de session SSO. Un connecteur côté serveur peut appeler directement cette route et y conserver le jeton.

Les administrateurs disposent aussi d’un **export CSV en ligne de toutes les transactions** dans la liste globale des transactions. Le jeton global est personnel et distinct des jetons par événement. L’export couvre tous les événements et inclut les transactions en échec. La colonne `montant` de cet export représente donc aussi des montants de tentatives de paiement.

#### Suivi CSV pour ONLYOFFICE Docs

Le plugin [Suivi CSV d’ESUP-Portail](https://github.com/EsupPortail/onlyoffice-esup-csv-tracking) utilise l’export en ligne avec ONLYOFFICE Docs 9.1 ou ultérieur. Installer l’archive `onlyoffice-esup-csv-tracking.plugin` depuis le gestionnaire de plugins. Pour la construire, exécuter `npm run package` à la racine du dépôt du plugin. Il est aussi possible de servir son dossier `plugin/` en HTTPS et d’enregistrer l’URL de son `config.json` dans `editorConfig.plugins.pluginsData`.

Si le panneau du plugin et Esup-Pay ont des origines différentes, définir `esup-pay.onlyoffice-origins` dans `esup-pay.properties` avec l’origine HTTPS du panneau, sans chemin ni barre oblique finale. Relever cette origine dans l’en-tête `Origin` de la requête CSV dans le navigateur. Plusieurs origines peuvent être séparées par des virgules. Le proxy doit transmettre la requête CORS `OPTIONS` à la route d’export.

```properties
esup-pay.onlyoffice-origins=https://onlyoffice.example.org
```

1. Dans un XLSX ouvert en édition, ouvrir **Modules complémentaires → Suivi CSV**.
2. Coller l’URL d’export et le jeton personnel seul, sans le préfixe `Bearer`, puis cliquer sur **Analyser le CSV**.
3. Vérifier le séparateur **point-virgule** et choisir **ID transaction** comme clé. Sélectionner le type **Nombre** pour **montant**, exprimé en centimes, et conserver les autres colonnes en texte.
4. Si les champs importés doivent refléter l’état courant de l’export, décocher l’option qui conserve les données des lignes absentes du prochain CSV. Le plugin conserve alors la clé et les annotations de ces lignes et efface leurs autres valeurs importées.
5. Cliquer sur **Enregistrer et importer**. Ajouter les annotations et les formules à droite des colonnes importées dans la feuille `CSV_Tracking`. Chaque utilisateur du classeur saisit son propre jeton.

Pour l’actualisation à l’ouverture, ajouter `asc.{D6A6E8CB-8351-4A58-9C00-F08E2FC43AB2}` à `editorConfig.plugins.autostart` et activer la mémorisation du jeton dans le panneau. Le jeton est conservé dans le navigateur. Garder le nom `CSV_Tracking` dans ONLYOFFICE Docs 9.1 pour que le plugin puisse agrandir les plages sources des tableaux croisés dynamiques.

## Installation 

### Pré-requis
* Java OpenJDK 17 : le mieux est de l'installer via le système de paquets de votre linux.
* Maven : le mieux est de l'installer via le système de paquets de votre linux.
* Postgresql (15, ...) : le mieux est de l'installer via le système de paquets de votre linux.
* Tomcat (Tomcat 10)

### PostgreSQL
* pg_hba.conf : ajout de 

``` 
host    all             all             127.0.0.1/32            password
``` 

* redémarrage de postgresql
* psql

```
create database esuppay;
create USER esuppay with password 'esup';
grant ALL ON DATABASE esuppay to esuppay;
ALTER DATABASE esuppay OWNER TO esuppay;
```

### Paramétrage mémoire JVM :

Pensez à paramétrer les espaces mémoire JVM : 
```
export JAVA_OPTS="-Xms512m -Xmx512m"
```

Pour maven :
```
export MAVEN_OPTS="-Xms512m -Xmx512m"
```

### Lancement simple avec jetty :
```
mvn jetty:run
```
Puis firefox http://localhost:8080


### Obtention du war pour déploiement sur tomcat ou autre :
```
mvn clean package
```

Cette commande construit le WAR sans exécuter les tests. Docker n’est pas requis.

### Tests automatisés

Exécuter `mvn test -DskipTests=false` avec un démon Docker accessible. Les tests des dépôts utilisent
Testcontainers pour démarrer un PostgreSQL 14 isolé sur un port disponible, puis
le supprimer en fin de suite. L'image `postgres:14` est téléchargée au premier
lancement si nécessaire. La base configurée pour l'application n'est pas utilisée.

La suite couvre les filtres, la pagination, le cloisonnement par événement, les
permissions métier, les statistiques SQL PostgreSQL, les réservations et limites
de paiement, les requêtes d'archivage, les logos BLOB et les conflits de version.
Les tests MockMvc vérifient le contrat HTTP de l’export utilisé par Suivi CSV. Les tests de format vérifient l’encodage UTF-8, les champs entre guillemets, la conservation de la clé et la protection des cellules texte. Les tests unitaires du plugin et ses scénarios Chromium s’exécutent avec `npm test` dans le [dépôt Suivi CSV](https://github.com/EsupPortail/onlyoffice-esup-csv-tracking#develop-and-test), après `npm ci` et `npx playwright install chromium`.

Le rendu navigateur, le JavaScript, CAS et les échanges réels avec Paybox restent
à valider séparément.

## POSTGRESQL

Pour une bonne gestion des blob de cette application (utilisés pour stocker les logos des formulaires de paiement), il faut ajouter dans PostgreSQL un trigger sur la base de données sur la table big_file.
La fonction lo_manage est nécessaire ici.

Sous debian : 
```
apt-get install postgresql-contrib
```

Puis la création de l'extension lo se fait via un super-user:

```
psql
\c esuppay
CREATE EXTENSION lo;
```
--

Et enfin ajout du trigger* : 
```
CREATE TRIGGER t_big_file BEFORE UPDATE OR DELETE ON big_file  FOR EACH ROW EXECUTE PROCEDURE lo_manage(binary_file);
```

CF https://doc.postgresql.fr/15/lo.html

\* afin que les tables soient préalablement créées, notamment la table big_file sur lequel on souhaite mettre le trigger lo_manage, vous devez démarrer l'application une fois ; en n'oubliant pas ensuite, pour ne pas écraser la base au redémarrage, de __modifier src/main/resources/META-INF/persistence.xml : create-> update__ - cf ci-dessous.



## Test / Environnement de développement avec DOCKER

### Développement

Pour faciliter le développement, un docker-compose est livré avec esup-pay. Celui-ci permet de monter les services requis suivants :
* un PostgreSQL
* un LDAP
* un CAS

Vous pouvez ainsi lancer depuis le répertoire __docker4dev__ :
```
docker compose up
```

Puis depuis le répertoire principal, vous lancez le jetty ainsi :
```
mvn clean jetty:run -Djetty.systemPropertiesFile=docker4dev/esup-pay4docker.properties
```

Avec les fichiers de configuration par défaut, un esup-pay est alors opérationnel.
Vous pouvez alors accéder à http://localhost:8080 et vous authentifier avec un des comptes suivants :
* admin/esup
* ventil/esup
* stat/esup

### Test

Si vous souhaitez tester esup-pay avec docker (sans lancer esup-pay manuellement depuis une jvm en local), vous pouvez lancer le docker compose avec le profile 'with-esup-pay' :

Depuis le répertoire __docker4dev__ :
```
docker compose --profile with-esup-pay up
```
Voir ci-dessus pour les comptes de test à utiliser.


### Récupération des transactions en erreur

À partir de la 2.3.0, esup-pay conserve également les transactions marquées en erreur par paybox, cela est notamment intéressant pour les paiements en n fois (notion d'abonnement).

Si vous souhaitez récupérer ces erreurs non persistées avant cette 2.3.0 en reprenant vos fichiers logs apache/nginx,
vous pouvez rejouer les appels de paybox via des commandes curl.

Exemple qui rejoue uniquement les transsactions liées à des abonnements et qui sont tombés en erreur : 
```
bzgrep 'GET /payboxcallback' /var/log/archives/esup-pay-access.log-202*.bz2  | fgrep idAbo | fgrep -v 'idAbo=0' | fgrep -v 'erreur=00000' | sed 's$.*GET $curl "http://localhost:8080$' | sed 's/ HTTP.*/"/' | sh 
```

