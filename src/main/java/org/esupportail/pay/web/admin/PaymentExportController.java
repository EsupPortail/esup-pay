/**
 * Licensed to ESUP-Portail under one or more contributor license
 * agreements. See the NOTICE file distributed with this work for
 * additional information regarding copyright ownership.
 *
 * ESUP-Portail licenses this file to you under the Apache License,
 * Version 2.0 (the "License"); you may not use this file except in
 * compliance with the License. You may obtain a copy of the License at:
 *
 * http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */
package org.esupportail.pay.web.admin;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.Principal;
import java.security.SecureRandom;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.Base64;
import java.util.HexFormat;
import java.util.regex.Pattern;

import jakarta.persistence.EntityManager;
import jakarta.persistence.LockModeType;
import jakarta.persistence.PersistenceContext;
import jakarta.servlet.http.HttpServletResponse;
import org.esupportail.pay.domain.PayEvt;
import org.esupportail.pay.domain.PaymentExportToken;
import org.esupportail.pay.repository.PayTransactionLogFilter;
import org.esupportail.pay.repository.PayTransactionLogRepository;
import org.esupportail.pay.repository.PayTransactionLogSpecifications;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.stereotype.Controller;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.ui.Model;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.server.ResponseStatusException;

@Controller
public class PaymentExportController {

    private static final String SETTINGS = "/admin/evts/{id}/fees/payment-export";
    private static final String GLOBAL_SETTINGS = "/admin/fees/payment-export";
    private static final String GLOBAL_EXPORT = "/api/payment-exports/all/payments.csv";
    // Real event IDs are positive. Scope zero is reserved for the global export.
    private static final long GLOBAL_SCOPE = 0L;
    private static final String EXPORT = "/api/payment-exports/{id}/payments.csv";
    private static final Pattern BEARER = Pattern.compile("Bearer +([A-Za-z0-9_-]{43})", Pattern.CASE_INSENSITIVE);
    private static final SecureRandom RANDOM = new SecureRandom();

    private final PayTransactionLogRepository transactions;
    private final CsvController csvController;
    private final String applicationUrl;

    @PersistenceContext
    private EntityManager entities;

    public PaymentExportController(PayTransactionLogRepository transactions, CsvController csvController,
                                   @Value("#{environment.getProperty('esup-pay.url', propertyConfigurer['esup-pay.url'])}")
                                   String applicationUrl) {
        this.transactions = transactions;
        this.csvController = csvController;
        this.applicationUrl = applicationUrl.replaceFirst("/+$", "");
    }

    @GetMapping(SETTINGS)
    @PreAuthorize("hasPermission(#id, 'view')")
    @Transactional(readOnly = true)
    public String settings(@PathVariable Long id, Principal principal, Model model, HttpServletResponse response) {
        PayEvt event = requireEvent(id, LockModeType.NONE);
        var key = new PaymentExportToken.Key(id, principal.getName());
        return renderSettings(event, entities.find(PaymentExportToken.class, key), model, response);
    }

    @PostMapping(SETTINGS)
    @PreAuthorize("hasPermission(#id, 'view')")
    @Transactional
    public String generate(@PathVariable Long id, Principal principal, Model model, HttpServletResponse response) {
        PayEvt event = requireEvent(id, LockModeType.PESSIMISTIC_WRITE);
        return generateForScope(id, event, principal, model, response);
    }

    @GetMapping(GLOBAL_SETTINGS)
    @PreAuthorize("hasRole('ADMIN')")
    @Transactional(readOnly = true)
    public String globalSettings(Principal principal, Model model, HttpServletResponse response) {
        var key = new PaymentExportToken.Key(GLOBAL_SCOPE, principal.getName());
        return renderSettings(null, entities.find(PaymentExportToken.class, key), model, response);
    }

    @PostMapping(GLOBAL_SETTINGS)
    @PreAuthorize("hasRole('ADMIN')")
    @Transactional
    public String generateGlobal(Principal principal, Model model, HttpServletResponse response) {
        return generateForScope(GLOBAL_SCOPE, null, principal, model, response);
    }

    private String generateForScope(long scope, PayEvt event, Principal principal, Model model,
                                    HttpServletResponse response) {
        byte[] secret = new byte[32];
        RANDOM.nextBytes(secret);
        String token = Base64.getUrlEncoder().withoutPadding().encodeToString(secret);
        String tokenDigest = digest(token);
        Instant expires = Instant.now().plus(90, ChronoUnit.DAYS);
        var key = new PaymentExportToken.Key(scope, principal.getName());
        var credential = new PaymentExportToken(key, tokenDigest, expires);
        if (scope == GLOBAL_SCOPE) {
            entities.createNativeQuery("""
                insert into payment_export_user_token (event_id, username, digest, expires_at)
                values (:scope, :username, :digest, :expires)
                on conflict (event_id, username) do update
                set digest = excluded.digest, expires_at = excluded.expires_at
                """)
                .setParameter("scope", scope)
                .setParameter("username", principal.getName())
                .setParameter("digest", tokenDigest)
                .setParameter("expires", expires)
                .executeUpdate();
        } else {
            entities.merge(credential);
        }
        model.addAttribute("authorization", "Bearer " + token);
        return renderSettings(event, credential, model, response);
    }

    @PostMapping(SETTINGS + "/revoke")
    @PreAuthorize("hasPermission(#id, 'view')")
    @Transactional
    public String revoke(@PathVariable Long id, Principal principal) {
        requireEvent(id, LockModeType.PESSIMISTIC_WRITE);
        var key = new PaymentExportToken.Key(id, principal.getName());
        PaymentExportToken credential = entities.find(PaymentExportToken.class, key);
        if (credential != null) {
            entities.remove(credential);
        }
        return "redirect:/admin/evts/" + id + "/fees/payment-export";
    }

    @PostMapping(GLOBAL_SETTINGS + "/revoke")
    @PreAuthorize("hasRole('ADMIN')")
    @Transactional
    public String revokeGlobal(Principal principal) {
        entities.createQuery("""
            delete from PaymentExportToken token
            where token.key.eventId = :scope and token.key.username = :username
            """)
            .setParameter("scope", GLOBAL_SCOPE)
            .setParameter("username", principal.getName())
            .executeUpdate();
        return "redirect:" + GLOBAL_SETTINGS;
    }

    @GetMapping(GLOBAL_EXPORT)
    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    public void downloadGlobal(
        @RequestHeader(value = HttpHeaders.AUTHORIZATION, defaultValue = "") String authorization,
        HttpServletResponse response) throws IOException {
        downloadForScope(GLOBAL_SCOPE, authorization, response);
    }

    @GetMapping(EXPORT)
    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    public void download(@PathVariable Long id,
                         @RequestHeader(value = HttpHeaders.AUTHORIZATION, defaultValue = "") String authorization,
                         HttpServletResponse response) throws IOException {
        if (id <= GLOBAL_SCOPE) throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        downloadForScope(id, authorization, response);
    }

    private void downloadForScope(long id, String authorization, HttpServletResponse response) throws IOException {
        response.setHeader(HttpHeaders.CACHE_CONTROL, "no-store");
        var bearer = BEARER.matcher(authorization);
        if (!bearer.matches() || entities.createQuery("""
                select 1 from PaymentExportToken token
                where token.key.eventId = :eventId and token.digest = :digest and token.expiresAt > :now
                """, Integer.class)
                .setParameter("eventId", id)
                .setParameter("digest", digest(bearer.group(1)))
                .setParameter("now", Instant.now())
                .setMaxResults(1)
                .getResultList().isEmpty()) {
            response.setHeader(HttpHeaders.WWW_AUTHENTICATE, "Bearer");
            response.setStatus(HttpServletResponse.SC_UNAUTHORIZED);
            return;
        }
        var specification = id == GLOBAL_SCOPE
            ? PayTransactionLogSpecifications.matching(PayTransactionLogFilter.builder().build())
            : PayTransactionLogSpecifications.forEvent(requireEvent(id, LockModeType.NONE), null,
                PayTransactionLogFilter.builder().successfulOnly(true).build());
        csvController.generateSpreadsheetCsv(response,
            batch -> transactions.findBy(specification, query -> query.slice(batch)).getContent());
    }

    private PayEvt requireEvent(Long id, LockModeType lockMode) {
        PayEvt event = entities.find(PayEvt.class, id, lockMode);
        if (event == null) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        }
        return event;
    }

    private String renderSettings(PayEvt event, PaymentExportToken credential, Model model,
                                  HttpServletResponse response) {
        response.setHeader(HttpHeaders.CACHE_CONTROL, "no-store");
        model.addAttribute("payEvt", event);
        model.addAttribute("globalExport", event == null);
        model.addAttribute("settingsPath", event == null ? GLOBAL_SETTINGS : SETTINGS.replace("{id}", event.getId().toString()));
        model.addAttribute("exportUrl", applicationUrl + (event == null ? GLOBAL_EXPORT : EXPORT.replace("{id}", event.getId().toString())));
        if (credential != null && credential.getExpiresAt().isAfter(Instant.now())) {
            model.addAttribute("expiresOn", credential.getExpiresAt().toString());
        }
        return "admin/fees-admin-view/payment-export";
    }

    private static String digest(String token) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256")
                .digest(token.getBytes(StandardCharsets.US_ASCII)));
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }
}
