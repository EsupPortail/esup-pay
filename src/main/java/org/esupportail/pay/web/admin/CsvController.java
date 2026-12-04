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

import org.springframework.web.bind.annotation.ModelAttribute;
import org.springframework.data.domain.Sort;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Pageable;
import java.util.function.Function;
import java.util.regex.Pattern;
import java.util.stream.Collectors;
import java.io.IOException;
import java.io.OutputStreamWriter;
import java.io.Writer;
import java.nio.charset.StandardCharsets;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;

import jakarta.annotation.Resource;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;

import org.apache.commons.lang3.StringUtils;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.esupportail.pay.repository.PayTransactionLogRepository;
import org.esupportail.pay.repository.PayTransactionLogFilter;
import org.esupportail.pay.repository.PayTransactionLogSpecifications;
import org.esupportail.pay.domain.Label.LOCALE_IDS;
import org.esupportail.pay.domain.PayTransactionLog;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Controller;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StopWatch;
import org.springframework.web.bind.annotation.RequestMapping;

@RequestMapping("/admin/csv")
@Controller
@Transactional
public class CsvController {

    @ModelAttribute("filter")
    public PayTransactionLogFilter transactionFilter() {
        return PayTransactionLogFilter.builder().successfulOnly(true).build();
    }


	private final Logger log = LoggerFactory.getLogger(getClass());
	private static final DateTimeFormatter CSV_DATE_FORMAT = DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm:ss");
    private static final String SPREADSHEET_SEPARATOR = ";";
    private static final Pattern FORMULA_PREFIX = Pattern.compile("^[\\s\\p{Cntrl}\\uFEFF]*[=+@-]",
        Pattern.UNICODE_CHARACTER_CLASS);

	@Resource
    PayTransactionLogRepository payTransactionLogRepository;
	
	@Value("${csv.separator:;}")
	private String separator;
	
	@RequestMapping
    public void getCsv(
        @ModelAttribute("filter") PayTransactionLogFilter filter,
        HttpServletRequest request, HttpServletResponse response) throws IOException {
		
        var specification = PayTransactionLogSpecifications.matching(filter);
        Function<Pageable, List<PayTransactionLog>> loadBatch =
            batch -> payTransactionLogRepository.findBy(specification, query -> query.slice(batch)).getContent();
		
        generateAndReturnCsv(response, loadBatch);

    }

    public void generateAndReturnCsv(HttpServletResponse response, Function<Pageable, List<PayTransactionLog>> loadBatch)
			throws IOException {
        writeCsv(response, loadBatch, false);
    }

    public void generateSpreadsheetCsv(HttpServletResponse response,
                                       Function<Pageable, List<PayTransactionLog>> loadBatch) throws IOException {
        writeCsv(response, loadBatch, true);
    }

    private void writeCsv(HttpServletResponse response, Function<Pageable, List<PayTransactionLog>> loadBatch,
                          boolean spreadsheet) throws IOException {
        String delimiter = spreadsheet ? SPREADSHEET_SEPARATOR : separator;
		StopWatch stopWatch = new StopWatch("Stream - build CSV and send it");
		stopWatch.start();
		
        response.setContentType("text/csv");
        response.setCharacterEncoding("utf-8");   
        response.setHeader("Content-Disposition","attachment; filename=\"esup-pay-transaction-log.csv\"");
        
		Writer writer = new OutputStreamWriter(response.getOutputStream(), StandardCharsets.UTF_8);
		
		List<String> headers = Arrays.asList("Date transaction", "payEvt", "payEvtMontant", "mail", "field1", "field2", "montant", "ID transaction");
		String csv = StringUtils.join(headers, delimiter);
		writer.write(csv);

        int offset = 0;
        int pageNumber = 0;
        int nbLine = 0;
        List<PayTransactionLog> txLogs;
        while ((txLogs = loadBatch.apply(PageRequest.of(pageNumber++, 100000, Sort.by("transactionDate", "id")))).size() > 0) {
        	log.debug("Build CSV Iteration - offset : " + offset);
	    	for(PayTransactionLog txLog : txLogs) {
	    		List<String> entries = new ArrayList<String>();
	    			entries.add(txLog.getTransactionDate().format(CSV_DATE_FORMAT));
	    		entries.add(txLog.getPayEvtMontant().getEvt().getTitle().getTranslation(LOCALE_IDS.fr));
	    		entries.add(txLog.getPayEvtMontant().getTitle().getTranslation(LOCALE_IDS.fr));
	    		entries.add(txLog.getMail());
	    		entries.add(txLog.getField1());
	    		entries.add(txLog.getField2());
	    		entries.add(txLog.getMontant());
	    		entries.add(txLog.getIdtrans());
                    csv = "\r\n" + (spreadsheet
                        ? entries.stream().map(CsvController::spreadsheetCell).collect(Collectors.joining(delimiter))
                        : StringUtils.join(entries, delimiter));
	    		writer.write(csv);
	    		nbLine++;
	    	} 
	    	offset += txLogs.size();
        }
    	stopWatch.stop();	    	
    	log.info("CSV of " + nbLine + " lines sent in " + stopWatch.getTotalTimeSeconds() + " sec.");

        writer.close();
	}

    private static String spreadsheetCell(String value) {
        if (value == null) {
            return "";
        }
        if (FORMULA_PREFIX.matcher(value).find()) {
            value = "'" + value;
        }
        if (value.contains(SPREADSHEET_SEPARATOR) || value.contains("\"")
                || value.contains("\r") || value.contains("\n")) {
            return "\"" + value.replace("\"", "\"\"") + "\"";
        }
        return value;
    }
}
